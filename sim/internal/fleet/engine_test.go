package fleet

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"
)

var now = time.Date(2026, 6, 7, 11, 0, 0, 0, time.UTC)

func at(hhmm string) time.Time {
	t, err := time.Parse("15:04", hhmm)
	if err != nil {
		panic(err)
	}
	return time.Date(2026, 6, 7, t.Hour(), t.Minute(), 0, 0, time.UTC)
}

func ptr[T any](v T) *T { return &v }

func idle(id string, battery float64) RobotSpec {
	return RobotSpec{ID: id, Zone: "A", Position: Cell{X: 1, Y: 1}, State: Idle, BatteryPct: battery}
}

func mustWorld(t *testing.T, s Spec) *World {
	t.Helper()
	w, err := New("test", now, s)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	return w
}

func mustRobot(t *testing.T, w *World, id string) Robot {
	t.Helper()
	r, err := w.Robot(id)
	if err != nil {
		t.Fatalf("Robot(%s): %v", id, err)
	}
	return r
}

func values(s Series) []float64 {
	out := make([]float64, len(s.Points))
	for i, p := range s.Points {
		out[i] = p.Value
	}
	return out
}

func TestBatteryDrainsByState(t *testing.T) {
	w := mustWorld(t, Spec{Telemetry: []string{"battery"}, Robots: []RobotSpec{
		idle("AMR-001", 80),
		{ID: "AMR-002", Zone: "A", State: Moving, BatteryPct: 80, Destination: &Cell{X: 40}},
		{ID: "AMR-003", Zone: "A", State: Charging, BatteryPct: 40},
		{ID: "AMR-004", Zone: "A", State: Idle, BatteryPct: 80, DrainFactor: 2},
		{ID: "AMR-005", Zone: "A", State: Charging, BatteryPct: 40, ChargeFactor: 0.5},
	}})
	got := map[string]float64{}
	for _, r := range w.Robots(RobotQuery{}) {
		got[r.ID] = r.BatteryPct
	}
	want := map[string]float64{"AMR-001": 77, "AMR-002": 70, "AMR-003": 76, "AMR-004": 74, "AMR-005": 58}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("battery after 2h = %v, want %v", got, want)
	}
}

func TestChargingStopsAtFullAndGoesIdle(t *testing.T) {
	w := mustWorld(t, Spec{Robots: []RobotSpec{{ID: "AMR-001", Zone: "A", State: Charging, BatteryPct: 90}}})
	// 90% to 100% takes about 34 minutes; the other 86 minutes it drains idle.
	r := mustRobot(t, w, "AMR-001")
	if r.BatteryPct != 98 || r.State != Idle {
		t.Fatalf("got battery %v state %s, want 98 idle", r.BatteryPct, r.State)
	}
}

func TestSamplesEveryTenMinutesOverTheWindow(t *testing.T) {
	w := mustWorld(t, Spec{Telemetry: []string{"battery", "motor_current"}, Robots: []RobotSpec{idle("AMR-001", 80)}})
	tel, err := w.Telemetry("AMR-001", History)
	if err != nil {
		t.Fatal(err)
	}
	b := tel["battery"]
	if len(b.Points) != 13 || !b.Points[0].TS.Equal(at("09:00")) || !b.Points[12].TS.Equal(now) {
		t.Fatalf("battery points: %d from %v to %v", len(b.Points), b.Points[0].TS, b.Points[len(b.Points)-1].TS)
	}
	if b.Unit != "pct" || tel["motor_current"].Unit != "amps" {
		t.Fatalf("units: %q %q", b.Unit, tel["motor_current"].Unit)
	}
	if _, ok := tel["battery_temp"]; ok {
		t.Fatal("reported a channel the fleet does not list")
	}
	last := b.Points[12].Value
	if r := mustRobot(t, w, "AMR-001"); r.BatteryPct != last {
		t.Fatalf("status battery %v differs from the last sample %v", r.BatteryPct, last)
	}
	short, _ := w.Telemetry("AMR-001", 30*time.Minute)
	if n := len(short["battery"].Points); n != 4 {
		t.Fatalf("30m window has %d points, want 4", n)
	}
}

func TestFaultRampsAndTriggerFiresOnce(t *testing.T) {
	w := mustWorld(t, Spec{
		Telemetry: []string{"motor_current"},
		Robots:    []RobotSpec{{ID: "AMR-001", Zone: "B", State: Moving, BatteryPct: 90, Destination: &Cell{X: 40}, CurrentTask: ptr("T-1")}},
		Faults: []Fault{{
			Robot: "AMR-001", Kind: "motor_overcurrent", Start: at("10:00"), RampMin: 60, Shape: Linear,
			Effects:  Effects{MotorCurrentA: 4},
			Triggers: []Trigger{{Metric: "motor_current", Gte: 6.5, Change: Change{State: Error, AddCode: "E-MOT-118", SpeedFactor: ptr(0.4)}}},
		}},
	})
	tel, _ := w.Telemetry("AMR-001", History)
	v := values(tel["motor_current"])
	if v[0] > 4.1 || v[0] < 3.9 || v[12] < 7.9 {
		t.Fatalf("motor current does not ramp from about 4 to about 8: %v", v)
	}
	r := mustRobot(t, w, "AMR-001")
	if r.State != Error || !reflect.DeepEqual(r.ErrorCodes, []string{"E-MOT-118"}) || r.CurrentTask == nil {
		t.Fatalf("after the trigger: %+v", r)
	}
}

func TestAmbientTemperatureSetsTheRestingBatteryTemperature(t *testing.T) {
	for _, tc := range []struct{ ambient, want float64 }{{0, 30}, {33, 33}} {
		w := mustWorld(t, Spec{AmbientTempC: tc.ambient, Telemetry: []string{"battery_temp"}, Robots: []RobotSpec{idle("AMR-001", 80)}})
		tel, _ := w.Telemetry("AMR-001", History)
		for _, v := range values(tel["battery_temp"]) {
			if v != tc.want {
				t.Fatalf("ambient %v: idle battery at %v, want %v", tc.ambient, v, tc.want)
			}
		}
	}
}

func TestAcceleratingShapeStartsSlow(t *testing.T) {
	f := Fault{Start: at("10:00"), RampMin: 60, Shape: Accelerating}
	if s := severity(f, at("10:30")); s != 0.25 {
		t.Fatalf("severity half way = %v, want 0.25", s)
	}
	if s := severity(f, at("09:59")); s != 0 {
		t.Fatalf("severity before start = %v", s)
	}
	if s := severity(f, at("11:00")); s != 1 {
		t.Fatalf("severity after ramp = %v", s)
	}
}

func TestEventsChangeStateTaskAndCodes(t *testing.T) {
	w := mustWorld(t, Spec{
		Robots: []RobotSpec{
			{ID: "AMR-001", Zone: "D", State: Moving, BatteryPct: 80, Destination: &Cell{X: 40}, CurrentTask: ptr("T-1")},
			idle("AMR-002", 70),
		},
		Events: []Event{
			{At: at("10:30"), Robot: "AMR-001", Change: Change{State: Idle, AddCode: "W-NAV-204", SpeedFactor: ptr(0.0)}},
			{At: at("10:40"), Robot: "AMR-002", Change: Change{Task: "T-9"}},
		},
	})
	a := mustRobot(t, w, "AMR-001")
	if a.State != Idle || a.ErrorCodes[0] != "W-NAV-204" || *a.CurrentTask != "T-1" {
		t.Fatalf("AMR-001: %+v", a)
	}
	if b := mustRobot(t, w, "AMR-002"); *b.CurrentTask != "T-9" {
		t.Fatalf("AMR-002 task: %v", b.CurrentTask)
	}
}

func TestOfflineRobotStopsReportingAndShowsItsLastBattery(t *testing.T) {
	w := mustWorld(t, Spec{
		Telemetry: []string{"battery"},
		Robots:    []RobotSpec{idle("AMR-001", 80)},
		Events:    []Event{{At: at("10:35"), Robot: "AMR-001", Change: Change{State: Offline}}},
	})
	tel, _ := w.Telemetry("AMR-001", History)
	points := tel["battery"].Points
	lastPoint := points[len(points)-1]
	if len(points) != 10 || !lastPoint.TS.Equal(at("10:30")) {
		t.Fatalf("offline robot has %d points, last at %v", len(points), lastPoint.TS)
	}
	if r := mustRobot(t, w, "AMR-001"); r.BatteryPct != lastPoint.Value {
		t.Fatalf("offline robot reports battery %v, want its last sample %v", r.BatteryPct, lastPoint.Value)
	}
}

func TestRobotDrivesTowardItsDestinationAndFinishesItsTask(t *testing.T) {
	w := mustWorld(t, Spec{Robots: []RobotSpec{
		{ID: "AMR-001", Zone: "A", Position: Cell{X: 0, Y: 0}, State: Moving, BatteryPct: 80, Destination: &Cell{X: 3, Y: 2}, CurrentTask: ptr("T-1")},
		{ID: "AMR-002", Zone: "A", Position: Cell{X: 0, Y: 0}, State: Moving, BatteryPct: 80, Destination: &Cell{X: 30, Y: 0}},
	}})
	if a := mustRobot(t, w, "AMR-001"); a.Position != (Cell{3, 2}) || a.State != Idle || a.CurrentTask != nil {
		t.Fatalf("AMR-001 did not arrive and finish: %+v", a)
	}
	// 120 minutes at 0.05 cells per minute is 6 cells.
	if b := mustRobot(t, w, "AMR-002"); b.Position != (Cell{6, 0}) || b.State != Moving {
		t.Fatalf("AMR-002: %+v", b)
	}
}

func TestPause(t *testing.T) {
	w := mustWorld(t, Spec{
		Robots: []RobotSpec{idle("AMR-001", 80), idle("AMR-002", 80)},
		Events: []Event{{At: at("10:00"), Robot: "AMR-002", Change: Change{State: Offline}}},
	})
	r, err := w.Pause("AMR-001")
	if err != nil || r.State != Paused {
		t.Fatalf("Pause: %+v %v", r, err)
	}
	if _, err := w.Pause("AMR-002"); !errors.Is(err, ErrUnreachable) {
		t.Fatalf("pausing an offline robot: %v", err)
	}
	if _, err := w.Pause("AMR-404"); !errors.Is(err, ErrUnknownRobot) {
		t.Fatalf("pausing an unknown robot: %v", err)
	}
}

func TestSameSpecSameWorld(t *testing.T) {
	s := Spec{
		Seed: 7, Telemetry: []string{"battery_temp", "motor_current", "localization_error"},
		Robots: []RobotSpec{{ID: "AMR-001", Zone: "A", State: Moving, BatteryPct: 80, Destination: &Cell{X: 40}}},
	}
	a, _ := mustWorld(t, s).Telemetry("AMR-001", History)
	b, _ := mustWorld(t, s).Telemetry("AMR-001", History)
	if !reflect.DeepEqual(a, b) {
		t.Fatal("two runs of the same spec differ")
	}
	s.Seed = 8
	c, _ := mustWorld(t, s).Telemetry("AMR-001", History)
	if reflect.DeepEqual(a, c) {
		t.Fatal("a different seed gave the same noise")
	}
}

func TestValidateReportsEveryProblem(t *testing.T) {
	err := Validate(now, Spec{
		Telemetry: []string{"battery", "wheel_speed"},
		Robots:    []RobotSpec{{ID: "AMR-001", State: Moving, BatteryPct: 120}, {ID: "AMR-001", State: "dancing"}},
		Faults: []Fault{{Robot: "AMR-009", Kind: "motor_overcurrent", Shape: "wobbly", Start: at("10:00"),
			Effects: Effects{BatteryTempC: 5}}},
		Events: []Event{{At: at("08:00"), Robot: "AMR-001"}},
	})
	if err == nil {
		t.Fatal("no error")
	}
	for _, want := range []string{
		`unknown channel "wheel_speed"`,
		"battery_pct 120 is outside 0-100",
		"a moving robot needs a destination",
		"id is used twice",
		`unknown state "dancing"`,
		"unknown robot",
		`unknown shape "wobbly"`,
		"cannot have the effect battery_temp_c",
		"inside the history window",
		"changes nothing",
	} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("missing %q in:\n%v", want, err)
		}
	}
}
