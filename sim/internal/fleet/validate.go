package fleet

import (
	"errors"
	"fmt"
	"slices"
	"time"
)

// check looks at one part of a Spec and reports every problem it finds. To add
// a rule, add a check to specChecks.
type check func(s Spec, w window) []string

type window struct{ start, now time.Time }

func (w window) contains(t time.Time) bool { return !t.Before(w.start) && !t.After(w.now) }

var specChecks = []check{
	checkTelemetry,
	checkRobots,
	checkFaults,
	checkEvents,
}

// Validate reports every problem with a Spec for a scenario whose clock is now.
func Validate(now time.Time, s Spec) error {
	if !onMinute(now) {
		return fmt.Errorf("now %s is not on a whole minute", now.Format(time.RFC3339))
	}
	w := window{start: now.Add(-History), now: now}
	var problems []error
	for _, c := range specChecks {
		for _, p := range c(s, w) {
			problems = append(problems, errors.New(p))
		}
	}
	return errors.Join(problems...)
}

func onMinute(t time.Time) bool { return t.Equal(t.Truncate(time.Minute)) }

func checkTelemetry(s Spec, _ window) []string {
	var out []string
	for i, name := range s.Telemetry {
		if _, ok := channelByName(name); !ok {
			out = append(out, fmt.Sprintf("telemetry: unknown channel %q", name))
		}
		if slices.Contains(s.Telemetry[:i], name) {
			out = append(out, fmt.Sprintf("telemetry: %q is listed twice", name))
		}
	}
	return out
}

func checkRobots(s Spec, _ window) []string {
	var out []string
	seen := map[string]bool{}
	for _, r := range s.Robots {
		at := fmt.Sprintf("robot %q", r.ID)
		switch {
		case r.ID == "":
			out = append(out, "robot: id is empty")
		case seen[r.ID]:
			out = append(out, at+": id is used twice")
		}
		seen[r.ID] = true
		if !slices.Contains(states, r.State) {
			out = append(out, fmt.Sprintf("%s: unknown state %q", at, r.State))
		}
		if r.BatteryPct < 0 || r.BatteryPct > 100 {
			out = append(out, fmt.Sprintf("%s: battery_pct %v is outside 0-100", at, r.BatteryPct))
		}
		if r.DrainFactor < 0 || r.ChargeFactor < 0 {
			out = append(out, at+": drain_factor and charge_factor cannot be negative")
		}
		if r.State == Moving && r.Destination == nil {
			out = append(out, at+": a moving robot needs a destination")
		}
	}
	return out
}

func robotIDs(s Spec) map[string]bool {
	ids := map[string]bool{}
	for _, r := range s.Robots {
		ids[r.ID] = true
	}
	return ids
}

func checkFaults(s Spec, w window) []string {
	var out []string
	ids := robotIDs(s)
	for i, f := range s.Faults {
		at := fmt.Sprintf("fault %d (%s on %s)", i, f.Kind, f.Robot)
		if !ids[f.Robot] {
			out = append(out, at+": unknown robot")
		}
		allowed, ok := faultKinds[f.Kind]
		if !ok {
			out = append(out, at+": unknown kind")
		}
		if f.Shape != Linear && f.Shape != Accelerating {
			out = append(out, fmt.Sprintf("%s: unknown shape %q", at, f.Shape))
		}
		if f.RampMin < 0 {
			out = append(out, at+": ramp_min is negative")
		}
		if f.Start.After(w.now) || !onMinute(f.Start) {
			out = append(out, at+": start must be on a whole minute, no later than now")
		}
		used := f.Effects.used()
		if len(used) == 0 {
			out = append(out, at+": has no effects")
		}
		for _, e := range used {
			if ok && !slices.Contains(allowed, e) {
				out = append(out, fmt.Sprintf("%s: a %s cannot have the effect %s", at, f.Kind, e))
			}
		}
		for j, t := range f.Triggers {
			tat := fmt.Sprintf("%s trigger %d", at, j)
			if _, ok := channelByName(t.Metric); !ok {
				out = append(out, fmt.Sprintf("%s: unknown metric %q", tat, t.Metric))
			}
			out = append(out, checkChange(tat, t.Change)...)
		}
	}
	return out
}

func checkEvents(s Spec, w window) []string {
	var out []string
	ids := robotIDs(s)
	for i, e := range s.Events {
		at := fmt.Sprintf("event %d (%s at %s)", i, e.Robot, e.At.Format(time.RFC3339))
		if !ids[e.Robot] {
			out = append(out, at+": unknown robot")
		}
		if !w.contains(e.At) || !onMinute(e.At) {
			out = append(out, at+": must be on a whole minute inside the history window")
		}
		out = append(out, checkChange(at, e.Change)...)
	}
	return out
}

func checkChange(at string, c Change) []string {
	var out []string
	if c.isEmpty() {
		out = append(out, at+": changes nothing")
	}
	if c.State != "" && !slices.Contains(states, c.State) {
		out = append(out, fmt.Sprintf("%s: unknown state %q", at, c.State))
	}
	if c.SpeedFactor != nil && (*c.SpeedFactor < 0 || *c.SpeedFactor > 1) {
		out = append(out, at+": speed_factor must be between 0 and 1")
	}
	if c.Task != "" && c.ClearTask {
		out = append(out, at+": cannot both set and clear the task")
	}
	return out
}
