// Command sim runs the fleet simulator.
//
//	sim serve  [-addr 127.0.0.1:8090]
//	sim export [-scenarios ../data/scenarios] [-out ../data/fleet] [-check]
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Oct4vius/fleet-incident-agent/sim/internal/api"
	"github.com/Oct4vius/fleet-incident-agent/sim/internal/snapshot"
)

const usage = "usage: sim serve [-addr host:port] | sim export [-scenarios dir] [-out dir] [-check]"

func main() {
	if len(os.Args) < 2 {
		fail(usage)
	}
	var err error
	switch os.Args[1] {
	case "serve":
		err = serve(os.Args[2:])
	case "export":
		err = export(os.Args[2:])
	default:
		fail(usage)
	}
	if err != nil {
		fail(err.Error())
	}
}

func fail(msg string) {
	fmt.Fprintln(os.Stderr, msg)
	os.Exit(1)
}

func serve(args []string) error {
	fs := flag.NewFlagSet("serve", flag.ExitOnError)
	addr := fs.String("addr", "127.0.0.1:8090", "listen address")
	_ = fs.Parse(args)

	srv := &http.Server{
		Addr:              *addr,
		Handler:           api.New(api.LoadFleet).Handler(),
		ReadHeaderTimeout: 5 * time.Second,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	log.Printf("fleet simulator listening on http://%s", *addr)
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func export(args []string) error {
	fs := flag.NewFlagSet("export", flag.ExitOnError)
	scenarios := fs.String("scenarios", "../data/scenarios", "directory of scenario files")
	out := fs.String("out", "../data/fleet", "directory for the snapshots")
	check := fs.Bool("check", false, "write nothing; fail if a snapshot is missing or out of date")
	_ = fs.Parse(args)

	res, err := snapshot.Export(*scenarios, *out, *check)
	if err != nil {
		return err
	}
	for _, name := range res.Written {
		fmt.Println("wrote", name)
	}
	if len(res.Stale) > 0 {
		hint := "run: go run ./cmd/sim export"
		if !*check {
			hint = "delete the snapshots that have no scenario"
		}
		return fmt.Errorf("out of date: %v\n%s", res.Stale, hint)
	}
	if *check {
		fmt.Println("snapshots are up to date")
	}
	return nil
}
