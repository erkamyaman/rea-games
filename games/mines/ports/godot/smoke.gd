# Smoke test of the playable scene, not part of the check: godot --headless --path ports/godot --script smoke.gd
# Loads main.tscn, picks a difficulty, sends key presses and mouse clicks through the window's input (so a Control
# that swallows clicks shows up here, at least with a display: run it under a real or virtual display to see that),
# and prints the game state. It proves the scene runs and reacts to input, not that it looks right.
extends SceneTree

var main

func key(code: int) -> void:
	var e := InputEventKey.new()
	e.keycode = code
	e.physical_keycode = code
	e.pressed = true
	root.push_input(e)

func click(at: Vector2, button: int) -> void:
	var e := InputEventMouseButton.new()
	e.position = at
	e.global_position = at
	e.button_index = button
	e.pressed = true
	root.push_input(e)
	var up := e.duplicate()
	up.pressed = false
	root.push_input(up)

func cell_center(x: int, y: int) -> Vector2:
	return main.board_origin() + (Vector2(x, y) + Vector2(0.5, 0.5)) * main.CELL

func count(grid: Array, value: int) -> int:
	var n := 0
	for col in grid:
		for v in col:
			if v == value:
				n += 1
	return n

func state() -> String:
	var g = main.game
	return "difficulty=%d firstClick=%s gameover=%s status=\"%s\" mines=%d flags=%d time=%d revealed=%d" % [
		g.difficulty, g.first_click, g.gameover, g.status, g.total_mines, g.total_flags, g.elapsed_time, count(g.revealed, 1)]

func _init() -> void:
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	var g = main.game
	print("start: ", state())
	click(main.level_rects()[1].get_center(), MOUSE_BUTTON_LEFT)
	print("clicked Medium: ", state())
	click(cell_center(15, 10), MOUSE_BUTTON_LEFT)
	print("left click (15, 10): ", state(), " clicked cell safe=", g.field[15][10] != -1)
	var hidden := Vector2i(-1, -1)
	for x in g.COLS:
		for y in g.ROWS:
			if hidden.x < 0 and g.revealed[x][y] != 1:
				hidden = Vector2i(x, y)
	click(cell_center(hidden.x, hidden.y), MOUSE_BUTTON_RIGHT)
	print("right click hidden ", hidden, ": flagged=", g.flags[hidden.x][hidden.y] == 1, " ", state())
	click(cell_center(hidden.x, hidden.y), MOUSE_BUTTON_RIGHT)
	print("right click again: flag mark=", g.flags[hidden.x][hidden.y], " ", state())
	main._process(2.5)
	print("2.5 s later: time=", g.elapsed_time)
	# a chord: flag every mine round an open number, then right click the number
	var chorded := false
	for x in range(1, g.COLS - 1):
		for y in range(1, g.ROWS - 1):
			if chorded or g.revealed[x][y] != 1 or g.field[x][y] < 1:
				continue
			var closed := 0
			for dx in [-1, 0, 1]:
				for dy in [-1, 0, 1]:
					if g.revealed[x + dx][y + dy] != 1 and g.flags[x + dx][y + dy] == -1:
						closed += 1
			if closed == 0:
				continue
			for dx in [-1, 0, 1]:
				for dy in [-1, 0, 1]:
					if g.field[x + dx][y + dy] == -1 and g.flags[x + dx][y + dy] != 1:
						click(cell_center(x + dx, y + dy), MOUSE_BUTTON_RIGHT)
			var before := count(g.revealed, 1)
			click(cell_center(x, y), MOUSE_BUTTON_RIGHT)
			print("chord on (", x, ", ", y, ") opened ", count(g.revealed, 1) - before, " cells: ", state())
			chorded = true
	# play on: open hidden cells left to right until the game ends
	var n := 0
	while not g.gameover and n < 600:
		var x: int = n % g.COLS
		var y: int = n / g.COLS
		if g.revealed[x][y] != 1 and g.flags[x][y] != 1:
			click(cell_center(x, y), MOUSE_BUTTON_LEFT)
		n += 1
	print("played out: ", state())
	main._process(3.0)
	print("timer stopped after the end: time=", g.elapsed_time)
	key(KEY_R)
	print("R: ", state())
	# a win: open one cell, then flag every mine (the cheat reads the field the scene holds)
	click(cell_center(0, 0), MOUSE_BUTTON_LEFT)
	for x in g.COLS:
		for y in g.ROWS:
			if g.field[x][y] == -1:
				click(cell_center(x, y), MOUSE_BUTTON_RIGHT)
	print("every mine flagged: ", state())
	key(KEY_R)
	key(KEY_M)
	print("M: ", state())
	key(KEY_3)
	print("3: ", state())
	key(KEY_ESCAPE)
	print("Escape: ", state())
	key(KEY_1)
	click(cell_center(0, 0), MOUSE_BUTTON_LEFT)
	click(Vector2(-5, -5), MOUSE_BUTTON_LEFT)
	print("1 then a click on (0, 0) and one off the board: ", state())
	main.queue_redraw()
	await process_frame
	await process_frame
	print("frames drawn ok")
	quit()
