package api

import (
	"encoding/json/v2"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const loadBody = `{
  "scenario_id": "test-01",
  "now": "2026-06-07T11:00:00Z",
  "fleet": {
    "seed": 1,
    "telemetry": ["battery", "motor_current"],
    "robots": [
      {"id": "AMR-001", "zone": "A", "position": {"x": 1, "y": 1}, "state": "idle", "battery_pct": 80, "current_task": null},
      {"id": "AMR-002", "zone": "B", "position": {"x": 12, "y": 3}, "state": "moving", "battery_pct": 60,
       "current_task": "T-1", "destination": {"x": 30, "y": 3}}
    ],
    "faults": [],
    "events": [{"at": "2026-06-07T10:00:00Z", "robot": "AMR-001", "state": "offline"}]
  }
}`

type client struct {
	t *testing.T
	h http.Handler
}

func newClient(t *testing.T) client {
	return client{t: t, h: New(LoadFleet).Handler()}
}

func (c client) do(method, path, body string) (int, map[string]any) {
	c.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	rec := httptest.NewRecorder()
	c.h.ServeHTTP(rec, req)
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		c.t.Fatalf("%s %s: body is not a JSON object: %q", method, path, rec.Body.String())
	}
	return rec.Code, out
}

func (c client) loaded() client {
	if code, out := c.do("POST", "/scenarios/load", loadBody); code != 200 {
		c.t.Fatalf("load: %d %v", code, out)
	}
	return c
}

func TestRobotEndpointsNeedALoadedScenario(t *testing.T) {
	c := newClient(t)
	if code, out := c.do("GET", "/robots", ""); code != 409 || !strings.Contains(out["error"].(string), "no scenario loaded") {
		t.Fatalf("GET /robots before load: %d %v", code, out)
	}
	if _, out := c.do("GET", "/healthz", ""); out["scenario_id"] != nil {
		t.Fatalf("healthz before load: %v", out)
	}
}

func TestLoadThenRead(t *testing.T) {
	c := newClient(t).loaded()
	if _, out := c.do("GET", "/healthz", ""); out["scenario_id"] != "test-01" {
		t.Fatalf("healthz: %v", out)
	}
	_, list := c.do("GET", "/robots?zone=B", "")
	robots := list["robots"].([]any)
	if len(robots) != 1 || robots[0].(map[string]any)["id"] != "AMR-002" {
		t.Fatalf("GET /robots?zone=B: %v", list)
	}
	_, robot := c.do("GET", "/robots/AMR-001", "")
	if robot["state"] != "offline" || robot["error_codes"] == nil {
		t.Fatalf("GET /robots/AMR-001: %v", robot)
	}
	_, tel := c.do("GET", "/robots/AMR-002/telemetry?window=30m", "")
	battery := tel["metrics"].(map[string]any)["battery"].(map[string]any)
	if len(battery["points"].([]any)) != 4 || battery["unit"] != "pct" || tel["from"] != "2026-06-07T10:30:00Z" {
		t.Fatalf("telemetry: %v", tel)
	}
}

func TestErrors(t *testing.T) {
	c := newClient(t).loaded()
	cases := []struct {
		method, path, body string
		code               int
		message            string
	}{
		{"GET", "/robots/AMR-404", "", 404, "no robot AMR-404"},
		{"GET", "/robots/AMR-002/telemetry?window=soon", "", 400, "invalid window"},
		{"POST", "/robots/AMR-001/pause", "", 409, "is offline"},
		{"POST", "/scenarios/load", `{"scenario_id": "x", "nope": 1}`, 400, "invalid request body"},
		{"POST", "/scenarios/load", `{"scenario_id": "x", "now": "2026-06-07T11:00:30Z", "fleet": {}}`, 422, "whole minute"},
		{"POST", "/scenarios/load", `{"now": "2026-06-07T11:00:00Z", "fleet": {}}`, 400, "scenario_id is required"},
	}
	for _, tc := range cases {
		code, out := c.do(tc.method, tc.path, tc.body)
		msg, _ := out["error"].(string)
		if code != tc.code || !strings.Contains(msg, tc.message) {
			t.Errorf("%s %s: got %d %q, want %d containing %q", tc.method, tc.path, code, msg, tc.code, tc.message)
		}
	}
}

func TestPauseChangesTheLoadedWorld(t *testing.T) {
	c := newClient(t).loaded()
	if code, out := c.do("POST", "/robots/AMR-002/pause", ""); code != 200 || out["state"] != "paused" {
		t.Fatalf("pause: %d %v", code, out)
	}
	if _, out := c.do("GET", "/robots/AMR-002", ""); out["state"] != "paused" || out["current_task"] != "T-1" {
		t.Fatalf("after pause: %v", out)
	}
	c.loaded()
	if _, out := c.do("GET", "/robots/AMR-002", ""); out["state"] != "moving" {
		t.Fatalf("a new load should reset the world: %v", out)
	}
}
