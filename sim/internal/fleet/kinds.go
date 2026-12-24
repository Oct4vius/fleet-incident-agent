package fleet

import "slices"

// effect names one field of Effects, as it is spelled in a scenario file.
type effect string

const (
	effectDrain        effect = "battery_drain_pct_per_h"
	effectBatteryTemp  effect = "battery_temp_c"
	effectMotorCurrent effect = "motor_current_a"
	effectLocalization effect = "localization_error_cm"
)

// faultKinds lists the kinds of fault and the effects each may have, so a
// scenario cannot describe, say, a "motor" fault that heats the battery.
var faultKinds = map[FaultKind][]effect{
	"battery_cell_fault": {effectDrain, effectBatteryTemp},
	"motor_overcurrent":  {effectMotorCurrent, effectDrain},
	"localization_drift": {effectLocalization},
}

// used lists the effects that are set (non-zero), sorted.
func (e Effects) used() []effect {
	var out []effect
	for name, v := range map[effect]float64{
		effectDrain:        e.BatteryDrainPctPerH,
		effectBatteryTemp:  e.BatteryTempC,
		effectMotorCurrent: e.MotorCurrentA,
		effectLocalization: e.LocalizationErrorCm,
	} {
		if v != 0 {
			out = append(out, name)
		}
	}
	slices.Sort(out)
	return out
}

func (e Effects) scaled(s float64) Effects {
	return Effects{
		BatteryDrainPctPerH: e.BatteryDrainPctPerH * s,
		BatteryTempC:        e.BatteryTempC * s,
		MotorCurrentA:       e.MotorCurrentA * s,
		LocalizationErrorCm: e.LocalizationErrorCm * s,
	}
}

func (e Effects) plus(o Effects) Effects {
	return Effects{
		BatteryDrainPctPerH: e.BatteryDrainPctPerH + o.BatteryDrainPctPerH,
		BatteryTempC:        e.BatteryTempC + o.BatteryTempC,
		MotorCurrentA:       e.MotorCurrentA + o.MotorCurrentA,
		LocalizationErrorCm: e.LocalizationErrorCm + o.LocalizationErrorCm,
	}
}
