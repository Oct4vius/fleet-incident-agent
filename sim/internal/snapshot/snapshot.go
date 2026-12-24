// Package snapshot runs the simulator for each scenario file and writes what it
// produced, so the agent's tests, CI and the console can read the same robot
// data without a running simulator.
package snapshot

import (
	"bytes"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/Oct4vius/fleet-incident-agent/sim/internal/fleet"
)

// Snapshot is the fleet of one scenario at its clock.
type Snapshot struct {
	ScenarioID string                             `json:"scenario_id"`
	Now        time.Time                          `json:"now"`
	Robots     []fleet.Robot                      `json:"robots"`
	Telemetry  map[string]map[string]fleet.Series `json:"telemetry"`
}

// scenarioFile is the part of a scenario file the simulator reads. Other
// members are the agent's business, so they are ignored here; the fleet block
// itself is decoded strictly.
type scenarioFile struct {
	ID    string         `json:"id"`
	Now   time.Time      `json:"now"`
	Fleet jsontext.Value `json:"fleet"`
}

// Build simulates one scenario file.
func Build(path string) (Snapshot, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return Snapshot{}, err
	}
	var file scenarioFile
	if err := json.Unmarshal(raw, &file); err != nil {
		return Snapshot{}, fmt.Errorf("%s: %w", path, err)
	}
	if len(file.Fleet) == 0 {
		return Snapshot{}, fmt.Errorf("%s: no fleet block", path)
	}
	var spec fleet.Spec
	if err := json.Unmarshal(file.Fleet, &spec, json.RejectUnknownMembers(true)); err != nil {
		return Snapshot{}, fmt.Errorf("%s: fleet: %w", path, err)
	}
	world, err := fleet.New(file.ID, file.Now, spec)
	if err != nil {
		return Snapshot{}, fmt.Errorf("%s: fleet:\n%w", path, err)
	}
	robots := world.Robots(fleet.RobotQuery{})
	telemetry := map[string]map[string]fleet.Series{}
	if len(spec.Telemetry) > 0 {
		for _, r := range robots {
			telemetry[r.ID], _ = world.Telemetry(r.ID, fleet.History)
		}
	}
	return Snapshot{ScenarioID: file.ID, Now: file.Now, Robots: robots, Telemetry: telemetry}, nil
}

// Encode is the committed form of a snapshot: indented, keys sorted, one
// trailing newline. The same snapshot always gives the same bytes.
func Encode(s Snapshot) ([]byte, error) {
	b, err := json.Marshal(s, json.Deterministic(true), jsontext.WithIndent("  "))
	if err != nil {
		return nil, err
	}
	return append(b, '\n'), nil
}

// Result says what Export did or, in check mode, would have done.
type Result struct {
	Written []string
	Stale   []string
}

// Export writes <outDir>/<id>.json for every <scenariosDir>/*.json. With check
// set it writes nothing and reports the snapshots that are missing, differ, or
// belong to no scenario.
func Export(scenariosDir, outDir string, check bool) (Result, error) {
	paths, err := filepath.Glob(filepath.Join(scenariosDir, "*.json"))
	if err != nil {
		return Result{}, err
	}
	slices.Sort(paths)
	var res Result
	expected := map[string]bool{}
	for _, path := range paths {
		snap, err := Build(path)
		if err != nil {
			return Result{}, err
		}
		if want := strings.TrimSuffix(filepath.Base(path), ".json"); snap.ScenarioID != want {
			return Result{}, fmt.Errorf("%s declares id %q", path, snap.ScenarioID)
		}
		name := snap.ScenarioID + ".json"
		expected[name] = true
		data, err := Encode(snap)
		if err != nil {
			return Result{}, err
		}
		target := filepath.Join(outDir, name)
		current, err := os.ReadFile(target)
		if err == nil && bytes.Equal(current, data) {
			continue
		}
		if check {
			res.Stale = append(res.Stale, name)
			continue
		}
		if err := os.MkdirAll(outDir, 0o755); err != nil {
			return Result{}, err
		}
		if err := os.WriteFile(target, data, 0o644); err != nil {
			return Result{}, err
		}
		res.Written = append(res.Written, name)
	}
	orphans, err := filepath.Glob(filepath.Join(outDir, "*.json"))
	if err != nil {
		return Result{}, err
	}
	for _, path := range orphans {
		if name := filepath.Base(path); !expected[name] {
			res.Stale = append(res.Stale, name+" (no scenario)")
		}
	}
	return res, nil
}
