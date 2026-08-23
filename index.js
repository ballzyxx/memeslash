// !pe                      -> Turn projectile exploit on and off. 
// !peall                   -> Make projectile exploit target all entities in your render range.
// !shiftpos <units>        -> Shift your vertical position by <units> units. 
// !pes <tick> <iterations> -> Projectile exploit will send at most <iterations> packets every <tick> milliseconds. 
//                             Default is 50 | 2.

module.exports = function ProjectileExploit(mod) {
	
	let enabled = true
	let targetAll = true
	let shiftpos = 0
	let cid = null
	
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
		shiftpos = parseFloat(offset)
		mod.command.message('ShiftPos set to '+(shiftpos)+'.')
	})
	
	mod.command.add('pes', (newTick, newIterations) => {
		timerTick = parseInt(newTick)
		timerIterations = parseInt(newIterations)
		enabled = true
		mod.command.message(`Now repeating every ${timerTick} ms, ${timerIterations} times`)
	})
	
	mod.hook('S_LOGIN', '*', (event) => {
		cid = event.gameId
		targets = []
		packets = []
		if (timeout !== null) {
			clearTimeout(timeout)
			timeout = null
		}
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
		targets.push(event.gameId)
	})
	
	mod.hook('S_DESPAWN_NPC', '*', (event) => {
		targets = targets.filter(t => t != event.gameId)
	})

	mod.hook('S_LOAD_TOPO', 3, () => {
		targets = []
		packets = []
		if (timeout !== null) {
			clearTimeout(timeout)
			timeout = null
		}
	})
	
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
			timeout = setTimeout(() => {
				runTimer()
			}, timerTick)
		}
	}
	
	function addPacket(pkt) {
		packets.push(pkt)
		if (timeout === null) {
			timeout = setTimeout(() => {
				runTimer()
			}, timerTick)
		}
	}
	
	function clearProjectile(projectileId) {
		packets = packets.filter(p => p.id != projectileId)
		
		if (packets.length === 0) {
			if (timeout !== null) {
				clearTimeout(timeout)
				timeout = null
			}
		}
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
}
