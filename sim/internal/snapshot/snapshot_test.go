package snapshot

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

const scenario = `{
  "id": "demo-01",
  "now": "2026-06-07T11:00:00Z",
  "title": "Members the simulator does not read are ignored",
  "fleet": {
    "seed": 3,
    "telemetry": ["battery"],
    "robots": [{"id": "AMR-001", "zone": "A", "position": {"x": 1, "y": 1}, "state": "idle", "battery_pct": 80, "current_task": null}],
    "faults": [],
    "events": []
  }
}`

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func dirs(t *testing.T) (string, string) {
	scenarios, out := t.TempDir(), t.TempDir()
	write(t, filepath.Join(scenarios, "demo-01.json"), scenario)
	return scenarios, out
}

func TestExportThenCheck(t *testing.T) {
	scenarios, out := dirs(t)
	res, err := Export(scenarios, out, false)
	if err != nil || !reflect.DeepEqual(res.Written, []string{"demo-01.json"}) {
		t.Fatalf("export: %+v %v", res, err)
	}
	data, _ := os.ReadFile(filepath.Join(out, "demo-01.json"))
	for _, want := range []string{`"scenario_id": "demo-01"`, `"battery_pct": 77`, `"unit": "pct"`} {
		if !strings.Contains(string(data), want) {
			t.Errorf("snapshot lacks %s:\n%s", want, data)
		}
	}
	if res, err := Export(scenarios, out, true); err != nil || len(res.Stale) != 0 {
		t.Fatalf("check right after export: %+v %v", res, err)
	}
}

func TestCheckFindsDriftAndOrphans(t *testing.T) {
	scenarios, out := dirs(t)
	if _, err := Export(scenarios, out, false); err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(scenarios, "demo-01.json"), strings.Replace(scenario, `"battery_pct": 80`, `"battery_pct": 70`, 1))
	write(t, filepath.Join(out, "gone-01.json"), "{}\n")
	res, err := Export(scenarios, out, true)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(res.Stale, []string{"demo-01.json", "gone-01.json (no scenario)"}) {
		t.Fatalf("stale: %v", res.Stale)
	}
}

func TestFleetBlockIsStrict(t *testing.T) {
	scenarios, out := dirs(t)
	write(t, filepath.Join(scenarios, "demo-01.json"), strings.Replace(scenario, `"seed": 3,`, `"seed": 3, "sed": 4,`, 1))
	if _, err := Export(scenarios, out, false); err == nil || !strings.Contains(err.Error(), "sed") {
		t.Fatalf("an unknown fleet member should fail: %v", err)
	}
}

func TestFileNameMustMatchID(t *testing.T) {
	scenarios, out := t.TempDir(), t.TempDir()
	write(t, filepath.Join(scenarios, "other-01.json"), scenario)
	if _, err := Export(scenarios, out, false); err == nil || !strings.Contains(err.Error(), "declares id") {
		t.Fatalf("got %v", err)
	}
}
