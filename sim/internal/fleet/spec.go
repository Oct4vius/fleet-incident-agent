// Package fleet simulates a warehouse robot fleet in fixed one-minute ticks.
//
// A Spec (the `fleet` block of a scenario file) gives each robot's state at the
// start of the history window, the faults that degrade robots over time and the
// discrete events that happen at set minutes. New runs the tick loop from the
// start of the window up to the scenario's clock and keeps the result in memory.
// There is no wall clock and no shared random source, so the same Spec always
// produces the same fleet.
package fleet

import "time"

// Cell is one square of the warehouse grid.
type Cell struct {
	X int `json:"x"`
	Y int `json:"y"`
}

// State is what a robot is doing. The values match the agent's robot states.
type State string

const (
	Idle     State = "idle"
	Moving   State = "moving"
	Charging State = "charging"
	Paused   State = "paused"
	Error    State = "error"
	Offline  State = "offline"
)

var states = []State{Idle, Moving, Charging, Paused, Error, Offline}

// Spec is the `fleet` block of a scenario file.
type Spec struct {
	// Seed for the telemetry noise.
	Seed uint64 `json:"seed"`
	// Warehouse temperature; a robot's battery sits at this when it is at rest. 0 means 30.
	AmbientTempC float64 `json:"ambient_temp_c,omitzero"`
	// Telemetry channels every robot in this fleet reports (see channels.go).
	Telemetry []string    `json:"telemetry"`
	Robots    []RobotSpec `json:"robots"`
	Faults    []Fault     `json:"faults"`
	Events    []Event     `json:"events"`
}

// RobotSpec is one robot at the start of the history window.
type RobotSpec struct {
	ID          string   `json:"id"`
	Zone        string   `json:"zone"`
	Position    Cell     `json:"position"`
	State       State    `json:"state"`
	BatteryPct  float64  `json:"battery_pct"`
	ErrorCodes  []string `json:"error_codes,omitzero"`
	CurrentTask *string  `json:"current_task"`
	// Where the robot drives to. Required for a moving robot.
	Destination *Cell `json:"destination,omitzero"`
	// Scales the robot's normal battery drain (a worn pack drains faster). 0 means 1.
	DrainFactor float64 `json:"drain_factor,omitzero"`
	// Scales the charging rate (a slower dock charges less per hour). 0 means 1.
	ChargeFactor float64 `json:"charge_factor,omitzero"`
}

// FaultKind names a kind of degradation and limits which effects it may have.
type FaultKind string

// Shape is how a fault's severity grows from 0 at its start to 1 after RampMin minutes.
type Shape string

const (
	Linear       Shape = "linear"
	Accelerating Shape = "accelerating"
)

// Fault degrades one robot over time. At full severity each effect is added in full.
type Fault struct {
	Robot    string    `json:"robot"`
	Kind     FaultKind `json:"kind"`
	Start    time.Time `json:"start"`
	RampMin  int       `json:"ramp_min"`
	Shape    Shape     `json:"shape"`
	Effects  Effects   `json:"effects"`
	Triggers []Trigger `json:"triggers,omitzero"`
}

// Effects are deltas on top of a robot's normal readings, at full severity.
type Effects struct {
	BatteryDrainPctPerH float64 `json:"battery_drain_pct_per_h,omitzero"`
	BatteryTempC        float64 `json:"battery_temp_c,omitzero"`
	MotorCurrentA       float64 `json:"motor_current_a,omitzero"`
	LocalizationErrorCm float64 `json:"localization_error_cm,omitzero"`
}

// Trigger applies a Change once, the first minute a channel reaches a threshold.
type Trigger struct {
	Metric string  `json:"metric"`
	Gte    float64 `json:"gte"`
	Change `json:",inline"`
}

// Event applies a Change to one robot at a set minute.
type Event struct {
	At     time.Time `json:"at"`
	Robot  string    `json:"robot"`
	Change `json:",inline"`
}

// Change is what a trigger or an event does to a robot. Unset fields leave it as it is.
type Change struct {
	State   State  `json:"state,omitzero"`
	AddCode string `json:"add_code,omitzero"`
	// Multiplies the robot's driving speed: 0 stops it, 0.4 is a limp mode.
	SpeedFactor *float64 `json:"speed_factor,omitzero"`
	Task        string   `json:"task,omitzero"`
	ClearTask   bool     `json:"clear_task,omitzero"`
	Destination *Cell    `json:"destination,omitzero"`
}

func (c Change) isEmpty() bool {
	return c.State == "" && c.AddCode == "" && c.SpeedFactor == nil && c.Task == "" && !c.ClearTask && c.Destination == nil
}

// Robot is a robot as the API and the snapshot report it. The fields and their
// order match the agent's Robot schema.
type Robot struct {
	ID          string   `json:"id"`
	Zone        string   `json:"zone"`
	State       State    `json:"state"`
	BatteryPct  float64  `json:"battery_pct"`
	ErrorCodes  []string `json:"error_codes"`
	Position    Cell     `json:"position"`
	CurrentTask *string  `json:"current_task"`
}

// Point is one telemetry sample.
type Point struct {
	TS    time.Time `json:"ts"`
	Value float64   `json:"value"`
}

// Series is one channel of one robot over the history window.
type Series struct {
	Unit   string  `json:"unit"`
	Points []Point `json:"points"`
}
