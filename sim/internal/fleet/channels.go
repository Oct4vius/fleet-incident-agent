package fleet

import "math"

// Normal readings of a healthy robot, before fault effects and noise.
const (
	ambientTempC       = 30.0
	drivingHeatC       = 1.0
	chargingHeatC      = 4.0
	drivingCurrentA    = 4.0
	standbyCurrentA    = 0.3
	baseLocalizationCm = 2.1
)

// channel is one telemetry stream. To add one, add an entry here (and its effect
// field, if a fault can change it); nothing else needs to change.
type channel struct {
	name     string
	unit     string
	decimals int
	// Half-width of the uniform noise added to each sample.
	noise float64
	// The noiseless reading. Triggers compare against this value.
	value func(r *robot, e Effects) float64
}

var channels = []channel{
	{name: "battery", unit: "pct", decimals: 0, noise: 0, value: func(r *robot, _ Effects) float64 {
		return r.battery
	}},
	{name: "battery_temp", unit: "celsius", decimals: 0, noise: 0.4, value: func(r *robot, e Effects) float64 {
		t := ambientTempC + e.BatteryTempC
		if r.driving() {
			t += drivingHeatC
		}
		if r.state == Charging {
			t += chargingHeatC
		}
		return t
	}},
	{name: "motor_current", unit: "amps", decimals: 1, noise: 0.1, value: func(r *robot, e Effects) float64 {
		if !r.driving() {
			return standbyCurrentA
		}
		return drivingCurrentA + e.MotorCurrentA
	}},
	{name: "localization_error", unit: "cm", decimals: 1, noise: 0.1, value: func(_ *robot, e Effects) float64 {
		return baseLocalizationCm + e.LocalizationErrorCm
	}},
}

func channelByName(name string) (channel, bool) {
	for _, c := range channels {
		if c.name == name {
			return c, true
		}
	}
	return channel{}, false
}

func round(v float64, decimals int) float64 {
	p := math.Pow10(decimals)
	return math.Round(v*p) / p
}
