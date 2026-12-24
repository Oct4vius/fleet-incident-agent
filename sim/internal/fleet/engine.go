package fleet

import (
	"errors"
	"slices"
	"time"
)

const (
	// Tick is the step of the simulation clock.
	Tick = time.Minute
	// SampleEvery is how often robots report telemetry.
	SampleEvery = 10 * time.Minute
	// History is how far back from the scenario's clock the simulation starts.
	History = 2 * time.Hour

	cellsPerMin      = 0.05
	drivingDrainPerH = 5.0
	standbyDrainPerH = 1.5
	chargingGainPerH = 18.0
	fullBattery      = 100.0
)

var (
	// ErrUnknownRobot means the fleet has no robot with that id.
	ErrUnknownRobot = errors.New("unknown robot")
	// ErrUnreachable means the robot is offline and cannot take a command.
	ErrUnreachable = errors.New("robot is offline")
)

type robot struct {
	id, zone string
	state    State
	battery  float64
	codes    []string
	pos      Cell
	task     *string
	dest     *Cell
	speed    float64
	drain    float64
	charge   float64
	ambient  float64
	progress float64
	rng      *rng
	series   map[string][]Point
	// The battery level of the last sample. An offline robot reports this.
	lastReportedBattery float64
}

func (r *robot) driving() bool {
	return r.dest != nil && r.speed > 0 && (r.state == Moving || r.state == Error)
}

type firedKey struct{ fault, trigger int }

// World is a simulated fleet at the scenario's clock.
type World struct {
	scenarioID string
	start, now time.Time
	spec       Spec
	robots     []*robot
	byID       map[string]*robot
	fired      map[firedKey]bool
}

// New validates the spec and runs the tick loop from now-History up to now.
func New(scenarioID string, now time.Time, spec Spec) (*World, error) {
	if err := Validate(now, spec); err != nil {
		return nil, err
	}
	w := &World{
		scenarioID: scenarioID,
		start:      now.Add(-History),
		now:        now,
		spec:       spec,
		byID:       map[string]*robot{},
		fired:      map[firedKey]bool{},
	}
	for _, rs := range spec.Robots {
		r := newRobot(rs, spec)
		w.robots = append(w.robots, r)
		w.byID[r.id] = r
	}
	w.run()
	return w, nil
}

// orOne reads an optional factor: 0 (unset) means 1.
func orOne(f float64) float64 {
	if f == 0 {
		return 1
	}
	return f
}

func newRobot(rs RobotSpec, spec Spec) *robot {
	ambient := spec.AmbientTempC
	if ambient == 0 {
		ambient = defaultAmbientC
	}
	return &robot{
		id:      rs.ID,
		zone:    rs.Zone,
		state:   rs.State,
		battery: rs.BatteryPct,
		codes:   slices.Clone(rs.ErrorCodes),
		pos:     rs.Position,
		task:    clonePtr(rs.CurrentTask),
		dest:    clonePtr(rs.Destination),
		speed:   1,
		drain:   orOne(rs.DrainFactor),
		charge:  orOne(rs.ChargeFactor),
		ambient: ambient,
		rng:     newRNG(spec.Seed, rs.ID),
		series:  map[string][]Point{},
	}
}

func clonePtr[T any](p *T) *T {
	if p == nil {
		return nil
	}
	v := *p
	return &v
}

// run is the tick loop. Each minute: apply that minute's events, work out the
// fault effects, fire triggers, take a sample if one is due, then advance the
// robots by one minute. The loop stops after sampling at now, so the fleet is
// left exactly at the scenario's clock.
func (w *World) run() {
	for t := w.start; ; t = t.Add(Tick) {
		w.applyEvents(t)
		effects := w.effectsAt(t)
		w.fireTriggers(effects)
		if t.Sub(w.start)%SampleEvery == 0 {
			w.sample(t, effects)
		}
		if !t.Before(w.now) {
			return
		}
		for _, r := range w.robots {
			advance(r, effects[r.id])
		}
	}
}

func (w *World) applyEvents(t time.Time) {
	for _, e := range w.spec.Events {
		if e.At.Equal(t) {
			apply(w.byID[e.Robot], e.Change)
		}
	}
}

func apply(r *robot, c Change) {
	if c.State != "" {
		r.state = c.State
	}
	if c.AddCode != "" && !slices.Contains(r.codes, c.AddCode) {
		r.codes = append(r.codes, c.AddCode)
	}
	if c.SpeedFactor != nil {
		r.speed = *c.SpeedFactor
	}
	if c.Task != "" {
		task := c.Task
		r.task = &task
	}
	if c.ClearTask {
		r.task = nil
	}
	if c.Destination != nil {
		r.dest = clonePtr(c.Destination)
	}
}

// severity grows from 0 at the fault's start to 1 after its ramp.
func severity(f Fault, t time.Time) float64 {
	if t.Before(f.Start) {
		return 0
	}
	if f.RampMin == 0 {
		return 1
	}
	u := min(t.Sub(f.Start).Minutes()/float64(f.RampMin), 1)
	if f.Shape == Accelerating {
		return u * u
	}
	return u
}

func (w *World) effectsAt(t time.Time) map[string]Effects {
	out := map[string]Effects{}
	for _, f := range w.spec.Faults {
		out[f.Robot] = out[f.Robot].plus(f.Effects.scaled(severity(f, t)))
	}
	return out
}

func (w *World) fireTriggers(effects map[string]Effects) {
	for i, f := range w.spec.Faults {
		r := w.byID[f.Robot]
		for j, trig := range f.Triggers {
			key := firedKey{i, j}
			if w.fired[key] {
				continue
			}
			c, _ := channelByName(trig.Metric)
			if c.value(r, effects[r.id]) >= trig.Gte {
				w.fired[key] = true
				apply(r, trig.Change)
			}
		}
	}
}

// sample records every channel the fleet reports. Noise is drawn for every
// channel, reported or not, so the sequence does not depend on the channel list.
func (w *World) sample(t time.Time, effects map[string]Effects) {
	for _, r := range w.robots {
		for _, c := range channels {
			v := round(c.value(r, effects[r.id])+r.rng.symmetric()*c.noise, c.decimals)
			if r.state == Offline || !slices.Contains(w.spec.Telemetry, c.name) {
				continue
			}
			r.series[c.name] = append(r.series[c.name], Point{TS: t, Value: v})
		}
		if r.state != Offline {
			r.lastReportedBattery = round(r.battery, 0)
		}
	}
}

// advance moves a robot one minute forward: battery, then position.
func advance(r *robot, e Effects) {
	switch {
	case r.state == Charging:
		r.battery = min(r.battery+chargingGainPerH*r.charge/60, fullBattery)
		if r.battery == fullBattery {
			r.state = Idle
		}
	case r.driving():
		r.battery -= drivingDrainPerH * r.drain / 60
	default:
		r.battery -= standbyDrainPerH * r.drain / 60
	}
	r.battery = max(r.battery-e.BatteryDrainPctPerH/60, 0)

	if !r.driving() {
		return
	}
	r.progress += cellsPerMin * r.speed
	for r.progress >= 1 && r.dest != nil {
		r.progress--
		r.pos = stepToward(r.pos, *r.dest)
		if r.pos == *r.dest {
			arrive(r)
		}
	}
}

// stepToward moves one cell along x first, then along y.
func stepToward(from, to Cell) Cell {
	switch {
	case from.X != to.X:
		from.X += sign(to.X - from.X)
	case from.Y != to.Y:
		from.Y += sign(to.Y - from.Y)
	}
	return from
}

func sign(n int) int {
	if n < 0 {
		return -1
	}
	return 1
}

func arrive(r *robot) {
	r.dest = nil
	r.progress = 0
	r.task = nil
	if r.state == Moving {
		r.state = Idle
	}
}
