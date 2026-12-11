# Smoke test of the playable scene, not part of the check: godot --headless --path ports/godot --script smoke.gd
# Loads main.tscn, feeds clicks through the window's input and prints the game state. Run it under a real or virtual
# display (xvfb-run) too: only there does a Control that swallows clicks show up. It proves the scene runs and reacts
# to input, not that it looks right.
extends SceneTree

var main

func click() -> void:
	var e := InputEventMouseButton.new()
	e.position = Vector2(100, 100)
	e.global_position = e.position
	e.button_index = MOUSE_BUTTON_LEFT
	e.pressed = true
	root.push_input(e)
	var up := e.duplicate()
	up.pressed = false
	root.push_input(up)

func _init() -> void:
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	var g = main.game
	print("start playing=", g.playing, " y=", g.by)
	click()
	main.advance()
	print("after click playing=", g.playing, " controls=", g.controls, " pipes=", g.pipes.size(), " used=", g.used)
	click()
	main.advance()
	print("after flap v=", g.bv)
	var n := 0
	while g.playing and n < 6000:
		main.advance()
		n += 1
	print("idle until the round ends frames=", n, " playing=", g.playing, " score=", g.score, " controls=", g.controls)
	click()
	main.advance()
	print("after restart playing=", g.playing, " y=", g.by, " score=", g.score)
	main.queue_redraw()
	await process_frame
	await process_frame
	print("frames drawn ok")
	quit()
