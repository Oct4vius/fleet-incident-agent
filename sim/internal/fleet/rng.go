package fleet

import "hash/fnv"

// rng is a splitmix64 generator. It is written here, not taken from math/rand,
// so the sequence for a seed is fixed by this file and cannot change with a Go
// release: committed snapshots must stay byte for byte reproducible.
type rng struct{ state uint64 }

// newRNG gives each robot its own stream, derived from the fleet seed and the
// robot id, so adding a robot does not change the noise of the others.
func newRNG(seed uint64, robotID string) *rng {
	h := fnv.New64a()
	h.Write([]byte(robotID))
	return &rng{state: seed ^ h.Sum64()}
}

func (r *rng) next() uint64 {
	r.state += 0x9E3779B97F4A7C15
	z := r.state
	z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9
	z = (z ^ (z >> 27)) * 0x94D049BB133111EB
	return z ^ (z >> 31)
}

// symmetric returns a value in [-1, 1).
func (r *rng) symmetric() float64 {
	return float64(r.next()>>11)/(1<<53)*2 - 1
}
