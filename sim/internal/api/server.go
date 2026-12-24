// Package api serves one simulated fleet over HTTP.
//
// The server holds a single world: POST /scenarios/load replaces it. Reads are
// safe to run in parallel; a load or a pause takes the lock alone.
package api

import (
	"encoding/json/v2"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/Oct4vius/fleet-incident-agent/sim/internal/fleet"
)

const maxBodyBytes = 1 << 20

// World is what the handlers need from a simulated fleet.
type World interface {
	ScenarioID() string
	Now() time.Time
	Robots(q fleet.RobotQuery) []fleet.Robot
	Robot(id string) (fleet.Robot, error)
	Telemetry(id string, window time.Duration) (map[string]fleet.Series, error)
	Pause(id string) (fleet.Robot, error)
}

// Loader builds a world from a scenario's fleet block.
type Loader func(scenarioID string, now time.Time, spec fleet.Spec) (World, error)

// LoadFleet is the Loader that runs the real simulation.
func LoadFleet(scenarioID string, now time.Time, spec fleet.Spec) (World, error) {
	w, err := fleet.New(scenarioID, now, spec)
	if err != nil {
		return nil, err // a nil *fleet.World inside a World would not compare equal to nil
	}
	return w, nil
}

// Server is the HTTP API. Create it with New.
type Server struct {
	load  Loader
	mu    sync.RWMutex
	world World
}

// New returns a server with no scenario loaded.
func New(load Loader) *Server { return &Server{load: load} }

// Handler routes the API.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.health)
	mux.HandleFunc("POST /scenarios/load", s.loadScenario)
	mux.HandleFunc("GET /robots", s.withWorld(s.listRobots))
	mux.HandleFunc("GET /robots/{id}", s.withWorld(s.getRobot))
	mux.HandleFunc("GET /robots/{id}/telemetry", s.withWorld(s.getTelemetry))
	mux.HandleFunc("POST /robots/{id}/pause", s.pauseRobot)
	return mux
}

type loadRequest struct {
	ScenarioID string     `json:"scenario_id"`
	Now        time.Time  `json:"now"`
	Fleet      fleet.Spec `json:"fleet"`
}

type scenarioInfo struct {
	ScenarioID string    `json:"scenario_id"`
	Now        time.Time `json:"now"`
	Robots     int       `json:"robots"`
}

type telemetryResponse struct {
	RobotID string                  `json:"robot_id"`
	From    time.Time               `json:"from"`
	To      time.Time               `json:"to"`
	Metrics map[string]fleet.Series `json:"metrics"`
}

func (s *Server) health(w http.ResponseWriter, _ *http.Request) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var scenario *string
	if s.world != nil {
		id := s.world.ScenarioID()
		scenario = &id
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "scenario_id": scenario})
}

func (s *Server) loadScenario(w http.ResponseWriter, r *http.Request) {
	var req loadRequest
	body := http.MaxBytesReader(w, r.Body, maxBodyBytes)
	if err := json.UnmarshalRead(body, &req, json.RejectUnknownMembers(true)); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("invalid request body: %v", err))
		return
	}
	if req.ScenarioID == "" {
		writeError(w, http.StatusBadRequest, "scenario_id is required")
		return
	}
	world, err := s.load(req.ScenarioID, req.Now, req.Fleet)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, fmt.Sprintf("invalid fleet: %v", err))
		return
	}
	s.mu.Lock()
	s.world = world
	s.mu.Unlock()
	writeJSON(w, http.StatusOK, scenarioInfo{
		ScenarioID: world.ScenarioID(),
		Now:        world.Now(),
		Robots:     len(world.Robots(fleet.RobotQuery{})),
	})
}

// withWorld runs a read handler under the read lock, or answers 409 if no
// scenario is loaded yet.
func (s *Server) withWorld(h func(http.ResponseWriter, *http.Request, World)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		s.mu.RLock()
		defer s.mu.RUnlock()
		if s.world == nil {
			writeError(w, http.StatusConflict, "no scenario loaded: POST /scenarios/load first")
			return
		}
		h(w, r, s.world)
	}
}

func (s *Server) listRobots(w http.ResponseWriter, r *http.Request, world World) {
	q := fleet.RobotQuery{Zone: r.URL.Query().Get("zone"), State: fleet.State(r.URL.Query().Get("state"))}
	robots := world.Robots(q)
	if robots == nil {
		robots = []fleet.Robot{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"robots": robots})
}

func (s *Server) getRobot(w http.ResponseWriter, r *http.Request, world World) {
	robot, err := world.Robot(r.PathValue("id"))
	if err != nil {
		writeRobotError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, robot)
}

func (s *Server) getTelemetry(w http.ResponseWriter, r *http.Request, world World) {
	window := fleet.History
	if raw := r.URL.Query().Get("window"); raw != "" {
		d, err := time.ParseDuration(raw)
		if err != nil || d <= 0 {
			writeError(w, http.StatusBadRequest, fmt.Sprintf("invalid window %q: use a duration such as 30m or 2h", raw))
			return
		}
		window = d
	}
	id := r.PathValue("id")
	metrics, err := world.Telemetry(id, window)
	if err != nil {
		writeRobotError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, telemetryResponse{RobotID: id, From: world.Now().Add(-window), To: world.Now(), Metrics: metrics})
}

// pauseRobot is the only command. The agent calls it after a human approves.
func (s *Server) pauseRobot(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.world == nil {
		writeError(w, http.StatusConflict, "no scenario loaded: POST /scenarios/load first")
		return
	}
	robot, err := s.world.Pause(r.PathValue("id"))
	if err != nil {
		writeRobotError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, robot)
}

func writeRobotError(w http.ResponseWriter, r *http.Request, err error) {
	id := r.PathValue("id")
	switch {
	case errors.Is(err, fleet.ErrUnknownRobot):
		writeError(w, http.StatusNotFound, fmt.Sprintf("no robot %s", id))
	case errors.Is(err, fleet.ErrUnreachable):
		writeError(w, http.StatusConflict, fmt.Sprintf("robot %s is offline", id))
	default:
		writeError(w, http.StatusInternalServerError, err.Error())
	}
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.MarshalWrite(w, v, json.Deterministic(true))
}
