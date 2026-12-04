// Every command starts with !pe:
// !pe                       -> Turn projectile exploit on and off (!pe on / !pe off also work).
// !pe s                     -> Show the settings, how many mobs it can aim at, and the last arrow's result.
// !pe all                   -> Make projectile exploit target all entities in your render range (on/off).
// !pe max <n>               -> Aim each arrow at the <n> nearest mobs only. 0 = every mob it can see (default).
// !pe report                -> Turn a chat line after every arrow on or off: mobs aimed at, mobs the server hit.
// !pe shift <units>         -> Shift your vertical position by <units> units. 0 = off.
// !pe repeat <tick> <count> -> Send at most <count> packets every <tick> milliseconds. Default is 10 50.
//                              !pe <tick> <count> is the same.
// !pe help                  -> List the commands in chat.
// Settings are saved in config.json, so they stay the same after a reload or a restart.

const migrate = require('./settings_migrator')

module.exports = function ProjectileExploit(mod) {

	// Saved settings. Toolbox loads config.json into mod.settings and saves it on close;
	// save() writes it right away after every change.
	if (!mod.settings || typeof mod.settings !== 'object') mod.settings = {}
	const s = mod.settings
	Object.assign(s, migrate(null, null, s))
	function save() {
		try { mod.saveSettings() } catch (_) {}
	}
	const msg = (text) => mod.command.message(text)
	const onOff = (v) => (v ? 'on' : 'off')

	// Known right away after a reload in game; S_LOGIN updates it on the next login.
	let cid = (mod.game && mod.game.me && mod.game.me.gameId) || null
	const isMe = (id) => cid !== null && id !== undefined && id !== null && String(id) === String(cid)

	let packets = []
	// NPCs it can aim at: everything in range except villagers, keyed by gameId.
	// Pets and summons have an owner: they're listed, but a cap (!pe max) never picks them.
	let targets = new Map()
	let timeout = null
	let lastJ = 0

	let curX = 0
	let curY = 0
	let curZ = 0

	// Per-arrow count for !pe s and !pe report: which mobs it aimed at, and which mobs the
	// server sent a hit result for (S_EACH_SKILL_RESULT from that arrow).
	let arrows = new Map()
	let lastArrow = null
	let warnShift = false

	function maxText() {
		return s.maxTargets > 0 ? `${s.maxTargets} nearest` : 'all'
	}

	function status() {
		let pets = 0
		for (const t of targets.values()) if (t.pet) pets++
		const mobs = targets.size - pets
		msg(`Memeslash ${onOff(s.enabled)} | aim at all: ${onOff(s.targetAll)} | mobs per arrow: ${maxText()} | arrow report: ${onOff(s.report)}`)
		msg(`Mobs in range it can aim at: ${mobs}${pets ? ` (plus ${pets} pets/summons)` : ''} | height shift: ${s.shiftpos} | repeat: ${s.timerIterations} every ${s.timerTick} ms`)
		msg(lastArrow
			? `Last arrow: aimed at ${lastArrow.aimed}, the server hit ${lastArrow.hit}.`
			: 'Last arrow: none yet. Shoot once, then !pe s again.')
	}

	// Every command starts with !pe.
	const HELP = [
		'!pe = on/off | !pe on | !pe off | !pe s = status',
		'!pe all = aim at every mob on/off | !pe max <n> = n nearest mobs per arrow (0 = all)',
		'!pe report = chat line after every arrow | !pe shift <units> = height shift (0 = off)',
		'!pe repeat <tick ms> <count> (or !pe <tick ms> <count>) = repeat speed, default 10 50',
	]

	function setEnabled(on) {
		s.enabled = on
		save()
		msg('Projectile exploit module '+(s.enabled?'enabled':'disabled')+'.')
	}

	function setRepeat(newTick, newIterations) {
		const tick = Number(newTick)
		const iterations = Number(newIterations)
		if (!Number.isInteger(tick) || tick < 1 || !Number.isInteger(iterations) || iterations < 1) {
			msg(`Now every ${s.timerTick} ms, ${s.timerIterations} times. Usage: !pe repeat <tick ms> <count> (whole numbers, 1 or more)`)
			return
		}
		s.timerTick = tick
		s.timerIterations = iterations
		s.enabled = true
		save()
		msg(`Now repeating every ${s.timerTick} ms, ${s.timerIterations} times`)
	}

	mod.command.add('pe', (sub, arg, arg2) => {
		const cmd = String(sub === undefined ? '' : sub).toLowerCase()
		switch (cmd) {
			case '':
				setEnabled(!s.enabled)
				return
			case 'on':
				setEnabled(true)
				return
			case 'off':
				setEnabled(false)
				return
			case 's':
			case 'status':
				status()
				return
			case 'all':
				s.targetAll = !s.targetAll
				save()
				msg('Targeting all '+(s.targetAll?'enabled':'disabled')+'.')
				return
			case 'max': {
				const n = Number(arg)
				if (arg === undefined || arg === '' || !Number.isInteger(n) || n < 0) {
					msg(`Mobs per arrow: ${maxText()}. Usage: !pe max <number> (0 = every mob it can see)`)
					return
				}
				s.maxTargets = n
				save()
				msg(n > 0
					? `Each arrow now aims at the ${n} nearest mob(s).${s.targetAll ? '' : ' Aim at all is off: turn it on with !pe all.'}`
					: 'Each arrow now aims at every mob it can see.')
				return
			}
			case 'report':
				s.report = !s.report
				save()
				msg(`Arrow report ${s.report ? 'on: one chat line after every arrow' : 'off'}.`)
				return
			case 'shift':
			case 'shiftpos': {
				const value = Number(arg)
				if (arg === undefined || arg === '' || !Number.isFinite(value)) {
					msg(`ShiftPos is ${s.shiftpos}. Usage: !pe shift <units> (a number, 0 = off)`)
					return
				}
				s.shiftpos = value
				save()
				msg('ShiftPos set to '+(s.shiftpos)+'.')
				return
			}
			case 'repeat':
			case 'pes':
				setRepeat(arg, arg2)
				return
			case 'help':
			case '?':
				for (const line of HELP) msg(line)
				return
			default:
				// !pe <tick> <count> is short for !pe repeat <tick> <count>
				if (/^\d+$/.test(cmd) && arg !== undefined) {
					setRepeat(cmd, arg)
					return
				}
				msg(`Unknown: !pe ${sub}. Commands:`)
				for (const line of HELP) msg(line)
		}
	})

	function stopTimer() {
		if (timeout !== null) {
			mod.clearTimeout(timeout)
			timeout = null
		}
	}

	function clearArrows() {
		for (const a of arrows.values()) mod.clearTimeout(a.timer)
		arrows = new Map()
	}

	mod.hook('S_LOGIN', '*', (event) => {
		cid = event.gameId
		targets = new Map()
		packets = []
		stopTimer()
		clearArrows()
		lastArrow = null
		warnShift = true
	})

	// The height shift is saved too, so say so once after login if it's not 0.
	mod.hook('S_SPAWN_ME', '*', () => {
		if (!warnShift) return
		warnShift = false
		if (s.shiftpos !== 0) msg(`Memeslash: height shift is ${s.shiftpos} (saved). !pe shift 0 turns it off.`)
	})

	mod.hook('C_PLAYER_LOCATION', 5, (event) => {
		curX = event.loc.x
		curY = event.loc.y
		curZ = event.loc.z
		if (s.shiftpos === 0) return
		event.loc.z += s.shiftpos
		event.dest.z += s.shiftpos
		return true
	})

	mod.hook('S_ACTION_STAGE', '*', (event) => {
		if (s.shiftpos === 0) return
		if (event.gameId != cid) return
		event.loc.x = curX
		event.loc.y = curY
		event.loc.z = curZ
		return true
	})

	mod.hook('S_ACTION_END', '*', (event) => {
		if (s.shiftpos === 0) return
		if (event.gameId != cid) return
		event.loc.x = curX
		event.loc.y = curY
		event.loc.z = curZ
		return true
	})

	mod.hook('S_SPAWN_NPC', '*', (event) => {
		// Merchants and other villagers can't be hit; skip them.
		if (event.villager) return
		const owner = event.owner
		targets.set(String(event.gameId), {
			gameId: event.gameId,
			x: event.loc ? event.loc.x : 0,
			y: event.loc ? event.loc.y : 0,
			pet: owner !== undefined && owner !== null && String(owner) !== '0',
		})
	})

	mod.hook('S_DESPAWN_NPC', '*', (event) => {
		targets.delete(String(event.gameId))
	})

	// Mobs move; keep their spot current so "nearest" stays right.
	mod.hook('S_NPC_LOCATION', '*', (event) => {
		const t = targets.get(String(event.gameId))
		if (!t || !event.loc) return
		t.x = event.loc.x
		t.y = event.loc.y
	})

	mod.hook('S_LOAD_TOPO', 3, () => {
		targets = new Map()
		packets = []
		stopTimer()
		clearArrows()
	})

	// mod.setTimeout timers stop when the mod is unloaded; plain setTimeout kept sending.
	function runTimer() {
		let i = 0
		let j = lastJ
		if (j >= packets.length) j = 0

		while (i < s.timerIterations && packets.length > 0) {
			mod.send('C_HIT_USER_PROJECTILE', 4, packets[j])
			i++
			j++
			if (j >= packets.length) j = 0
		}

		lastJ = j

		if (timeout !== null && packets.length > 0) {
			timeout = mod.setTimeout(() => {
				runTimer()
			}, s.timerTick)
		} else {
			timeout = null
		}
	}

	function addPacket(pkt) {
		packets.push(pkt)
		if (timeout === null) {
			timeout = mod.setTimeout(() => {
				runTimer()
			}, s.timerTick)
		}
	}

	function clearProjectile(projectileId) {
		packets = packets.filter(p => p.id != projectileId)

		if (packets.length === 0) stopTimer()
	}

	// No cap: every NPC it can see, as before. With a cap: the nearest <n> mobs to where the
	// arrow starts, never pets or summons.
	function pickTargets(from) {
		const all = [...targets.values()]
		if (!(s.maxTargets > 0)) return all
		return all
			.filter(t => !t.pet)
			.map(t => ({ t, d: (t.x - from.x) ** 2 + (t.y - from.y) ** 2 }))
			.sort((a, b) => a.d - b.d)
			.slice(0, s.maxTargets)
			.map(a => a.t)
	}

	// ---- per-arrow count ----
	function finishArrow(key) {
		const a = arrows.get(key)
		if (!a) return
		arrows.delete(key)
		mod.clearTimeout(a.timer)
		lastArrow = { aimed: a.aimed.size, hit: a.hit.size }
		if (s.report) msg(`Arrow: aimed at ${a.aimed.size} mob(s), the server hit ${a.hit.size}.`)
	}

	function arrowEnding(key) {
		const a = arrows.get(key)
		if (!a || a.ending) return
		a.ending = true
		mod.clearTimeout(a.timer)
		// hit results can arrive a moment after the arrow ends
		a.timer = mod.setTimeout(() => finishArrow(key), 1000)
	}

	mod.hook('S_START_USER_PROJECTILE', '*', (event) => {
		if (!isMe(event.gameId)) return
		const key = String(event.id)
		const arrow = { aimed: new Set(), hit: new Set(), ending: false, timer: null }
		arrow.timer = mod.setTimeout(() => finishArrow(key), 10000)
		arrows.set(key, arrow)

		if (!s.enabled) return

		if (s.targetAll) {
			// Hit all mobs (or the nearest <n> with !pe max)
			for (let tgt of pickTargets(event.loc || { x: curX, y: curY })) {
				arrow.aimed.add(String(tgt.gameId))
				let packet = {
					id: event.id,
					end: false,
					loc: {
						x: event.loc.x,
						y: event.loc.y,
						z: event.loc.z
					},
					targets: [
						{
							gameId: tgt.gameId
						}
					]
				}
				addPacket(packet)
			}
		}
	})

	mod.hook('C_HIT_USER_PROJECTILE', '*', (event) => {
		if (event.end) {
			clearProjectile(event.id)
			arrowEnding(String(event.id))
			return
		}

		const arrow = arrows.get(String(event.id))
		if (arrow) for (const t of event.targets || []) arrow.aimed.add(String(t.gameId))

		if (!s.enabled) return

		// Add the hit packet to repeat queue (this makes it hit multiple times)
		addPacket(event)

		// Don't block - let the original hit go through too
		return true
	})

	mod.hook('S_END_USER_PROJECTILE', '*', (event) => {
		clearProjectile(event.id)
		arrowEnding(String(event.id))
	})

	// Hit results for your arrows: owner is you, source is the arrow.
	mod.hook('S_EACH_SKILL_RESULT', '*', (event) => {
		if (!isMe(event.owner)) return
		const arrow = arrows.get(String(event.source))
		if (arrow) arrow.hit.add(String(event.target))
	})

	this.destructor = () => {
		stopTimer()
		clearArrows()
		packets = []
		targets = new Map()
	}
}
