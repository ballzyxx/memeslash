// Memeslash settings (config.json). Toolbox calls this when the file is missing or its
// version changes. Every value is checked here, so index.js can trust what it gets.
const DEFAULTS = {
	enabled: true,      // !pe
	targetAll: true,    // !peall
	maxTargets: 0,      // !pe max <n>: nearest <n> mobs per arrow, 0 = every mob it can see
	report: false,      // !pe report: chat line after every arrow
	shiftpos: 0,        // !shiftpos <units>
	timerTick: 10,      // !pes <tick> <iterations>
	timerIterations: 50,
}

module.exports = function migrate(_fromVersion, _toVersion, settings) {
	const prior = (settings && typeof settings === 'object') ? settings : {}
	const out = {}
	const bool = (k) => { out[k] = typeof prior[k] === 'boolean' ? prior[k] : DEFAULTS[k] }
	const int = (k, min) => { const n = Number(prior[k]); out[k] = (Number.isInteger(n) && n >= min) ? n : DEFAULTS[k] }
	bool('enabled')
	bool('targetAll')
	int('maxTargets', 0)
	bool('report')
	const shift = Number(prior.shiftpos)
	out.shiftpos = Number.isFinite(shift) ? shift : DEFAULTS.shiftpos
	int('timerTick', 1)
	int('timerIterations', 1)
	return out
}
