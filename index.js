// !pe                      -> Turn projectile exploit on and off. 
// !peall                   -> Make projectile exploit target all entities in your render range.
// !shiftpos <units>        -> Shift your vertical position by <units> units. 
// !pes <tick> <iterations> -> Projectile exploit will send at most <iterations> packets every <tick> milliseconds. 
//                             Default is 10 | 50.

module.exports = function ProjectileExploit(mod) {
	
	let enabled = true
	let targetAll = true
	let shiftpos = 0
	// Known right away after a reload in game; S_LOGIN updates it on the next login.
	let cid = (mod.game && mod.game.me && mod.game.me.gameId) || null
	
	let packets = []
	let targets = []
	let timeout = null
	
	let timerTick = 10
	let timerIterations = 50
	let lastJ = 0
	
	let curX = 0
	let curY = 0
	let curZ = 0
	
	mod.command.add('pe', () => {
		enabled = !enabled
		mod.command.message('Projectile exploit module '+(enabled?'enabled':'disabled')+'.')
	})
	
	mod.command.add('peall', () => {
		targetAll = !targetAll
		mod.command.message('Targeting all '+(targetAll?'enabled':'disabled')+'.')
	})
	
	mod.command.add('shiftpos', (offset) => {
		const value = Number(offset)
		if (offset === undefined || offset === '' || !Number.isFinite(value)) {
			mod.command.message(`ShiftPos is ${shiftpos}. Usage: !shiftpos <units> (a number, 0 = off)`)
			return
		}
		shiftpos = value
		mod.command.message('ShiftPos set to '+(shiftpos)+'.')
	})
	
	mod.command.add('pes', (newTick, newIterations) => {
		const tick = Number(newTick)
		const iterations = Number(newIterations)
		if (!Number.isInteger(tick) || tick < 1 || !Number.isInteger(iterations) || iterations < 1) {
			mod.command.message(`Now every ${timerTick} ms, ${timerIterations} times. Usage: !pes <tick ms> <iterations> (whole numbers, 1 or more)`)
			return
		}
		timerTick = tick
		timerIterations = iterations
		enabled = true
		mod.command.message(`Now repeating every ${timerTick} ms, ${timerIterations} times`)
	})
	
	function stopTimer() {
		if (timeout !== null) {
			mod.clearTimeout(timeout)
			timeout = null
		}
	}

	mod.hook('S_LOGIN', '*', (event) => {
		cid = event.gameId
		targets = []
		packets = []
		stopTimer()
	})
	
	mod.hook('C_PLAYER_LOCATION', 5, (event) => {
		curX = event.loc.x
		curY = event.loc.y
		curZ = event.loc.z
		if (shiftpos === 0) return
		event.loc.z += shiftpos
		event.dest.z += shiftpos
		return true
	})
	
	mod.hook('S_ACTION_STAGE', '*', (event) => {
		if (shiftpos === 0) return
		if (event.gameId != cid) return
		event.loc.x = curX
		event.loc.y = curY
		event.loc.z = curZ
		return true
	})
	
	mod.hook('S_ACTION_END', '*', (event) => {
		if (shiftpos === 0) return
		if (event.gameId != cid) return
		event.loc.x = curX
		event.loc.y = curY
		event.loc.z = curZ
		return true
	})
	
	mod.hook('S_SPAWN_NPC', '*', (event) => {
		// Merchants and other villagers can't be hit; skip them.
		if (event.villager) return
		if (!targets.some(t => t == event.gameId)) targets.push(event.gameId)
	})
	
	mod.hook('S_DESPAWN_NPC', '*', (event) => {
		targets = targets.filter(t => t != event.gameId)
	})

	mod.hook('S_LOAD_TOPO', 3, () => {
		targets = []
		packets = []
		stopTimer()
	})
	
	// mod.setTimeout timers stop when the mod is unloaded; plain setTimeout kept sending.
	function runTimer() {
		let i = 0
		let j = lastJ
		if (j >= packets.length) j = 0
		
		while (i < timerIterations && packets.length > 0) {
			mod.send('C_HIT_USER_PROJECTILE', 4, packets[j])
			i++
			j++
			if (j >= packets.length) j = 0
		}
		
		lastJ = j
		
		if (timeout !== null && packets.length > 0) {
			timeout = mod.setTimeout(() => {
				runTimer()
			}, timerTick)
		} else {
			timeout = null
		}
	}
	
	function addPacket(pkt) {
		packets.push(pkt)
		if (timeout === null) {
			timeout = mod.setTimeout(() => {
				runTimer()
			}, timerTick)
		}
	}
	
	function clearProjectile(projectileId) {
		packets = packets.filter(p => p.id != projectileId)
		
		if (packets.length === 0) stopTimer()
	}
	
	mod.hook('S_START_USER_PROJECTILE', '*', (event) => {
		if (!enabled) return
		if (event.gameId != cid) return
		
		if (targetAll) {
			// Hit all mobs
			for (let tgt of targets) {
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
							gameId: tgt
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
			return
		}
		
		if (!enabled) return
		
		// Add the hit packet to repeat queue (this makes it hit multiple times)
		addPacket(event)
		
		// Don't block - let the original hit go through too
		return true
	})
	
	mod.hook('S_END_USER_PROJECTILE', '*', (event) => {
		clearProjectile(event.id)
	})

	this.destructor = () => {
		stopTimer()
		packets = []
		targets = []
	}
}
