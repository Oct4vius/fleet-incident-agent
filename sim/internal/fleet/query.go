package fleet

import (
	"slices"
	"time"
)

// RobotQuery filters Robots. Empty fields match everything.
type RobotQuery struct {
	Zone  string
	State State
}

// ScenarioID is the scenario this world was built from.
func (w *World) ScenarioID() string { return w.scenarioID }

// Now is the scenario's clock.
func (w *World) Now() time.Time { return w.now }

// Robots lists the robots that match q, in the order of the spec.
func (w *World) Robots(q RobotQuery) []Robot {
	var out []Robot
	for _, r := range w.robots {
		if (q.Zone == "" || r.zone == q.Zone) && (q.State == "" || r.state == q.State) {
			out = append(out, r.view())
		}
	}
	return out
}

// Robot returns one robot.
func (w *World) Robot(id string) (Robot, error) {
	r, ok := w.byID[id]
	if !ok {
		return Robot{}, ErrUnknownRobot
	}
	return r.view(), nil
}

// Telemetry returns every reported channel of one robot, with the points no
// older than now-window. A window longer than History returns the whole history.
func (w *World) Telemetry(id string, window time.Duration) (map[string]Series, error) {
	r, ok := w.byID[id]
	if !ok {
		return nil, ErrUnknownRobot
	}
	from := w.now.Add(-window)
	out := map[string]Series{}
	for _, name := range w.spec.Telemetry {
		c, _ := channelByName(name)
		points := []Point{}
		for _, p := range r.series[name] {
			if !p.TS.Before(from) {
				points = append(points, p)
			}
		}
		out[name] = Series{Unit: c.unit, Points: points}
	}
	return out, nil
}

// Pause stops a robot where it is. It keeps its task and its error codes.
// Pausing a paused robot changes nothing.
func (w *World) Pause(id string) (Robot, error) {
	r, ok := w.byID[id]
	if !ok {
		return Robot{}, ErrUnknownRobot
	}
	if r.state == Offline {
		return Robot{}, ErrUnreachable
	}
	r.state = Paused
	return r.view(), nil
}

// view is the robot as it reports itself. An offline robot cannot report, so
// it shows the battery level of its last sample.
func (r *robot) view() Robot {
	battery := round(r.battery, 0)
	if r.state == Offline {
		battery = r.lastReportedBattery
	}
	return Robot{
		ID:          r.id,
		Zone:        r.zone,
		State:       r.state,
		BatteryPct:  battery,
		ErrorCodes:  slices.Clone(r.codes),
		Position:    r.pos,
		CurrentTask: clonePtr(r.task),
	}
}
