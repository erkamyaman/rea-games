# Playable Mines in Godot. On the start screen 1, 2 and 3 (or a click on a button) pick Easy, Medium or Insane.
# On the board a left click opens a cell, a right click flags or unflags a hidden cell, and a right click on an
# open number opens its other neighbours when enough flags sit around it (the chord in GAME.md). R starts a new
# board at the same difficulty, M or Escape goes back to the start screen. The rules are mines.gd, the file the
# check runs; the art is flat shapes drawn here.
extends Control

const Mines := preload("res://mines.gd")

# The check feeds mines.gd recorded random numbers; the scene draws fresh ones instead. Nothing else changes.
class LiveMines extends "res://mines.gd":
	func _init() -> void:
		super([])

	func rng() -> float:
		return randf()

const CELL := 26.0
const TOP := 64.0 # the counters above the board
const BOTTOM := 40.0 # the key help under the board
const BG := Color("12151c")
const PANEL := Color("1b202b")
const INK := Color("e6ebf5")
const MUTED := Color("8f9bb3")
const HIDDEN := Color("2b3447")
const HIDDEN_EDGE := Color("364159")
const OPEN := Color("181d27")
const BOOM := Color("ef5350")
const MISSED := Color("4b2c32")
const FLAG := Color("ff5252")
const WIN := Color("4caf50")
const NUM_COLORS := {1: Color("64b5f6"), 2: Color("81c784"), 3: Color("e57373"), 4: Color("9575cd"),
	5: Color("ffb74d"), 6: Color("4dd0e1"), 7: Color("f06292"), 8: Color("cfd8dc")}
const LEVELS := [["easy", "Easy", "1 in 9 cells is a mine"], ["medium", "Medium", "1 in 6"], ["insane", "Insane", "1 in 3"]]

var game
var carry_ms := 0.0 # the part of a millisecond the rules have not seen yet

func _ready() -> void:
	randomize()
	game = LiveMines.new()
	queue_redraw()

func act(action: Dictionary) -> void:
	game.step(0, action)
	queue_redraw()

func _process(delta: float) -> void:
	carry_ms += delta * 1000.0
	var whole := int(carry_ms)
	carry_ms -= whole
	var before: int = game.elapsed_time
	game.step(whole, null)
	if game.elapsed_time != before:
		queue_redraw()

# where the board starts, centred in the window
func board_origin() -> Vector2:
	var board := Vector2(Mines.COLS * CELL, Mines.ROWS * CELL + TOP + BOTTOM)
	return ((size - board) / 2.0).floor() + Vector2(0, TOP)

# the cell under a point, or (-1, -1) off the board
func cell_at(p: Vector2) -> Vector2i:
	var q := (p - board_origin()) / CELL
	var c := Vector2i(floori(q.x), floori(q.y))
	if c.x < 0 or c.y < 0 or c.x >= Mines.COLS or c.y >= Mines.ROWS:
		return Vector2i(-1, -1)
	return c

# the three difficulty buttons of the start screen
func level_rects() -> Array:
	var w := 220.0
	var h := 64.0
	var top := size.y / 2.0 - 70.0
	var out := []
	for i in LEVELS.size():
		out.append(Rect2(Vector2((size.x - w) / 2.0, top + i * (h + 14.0)), Vector2(w, h)))
	return out

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventKey and e.pressed and not e.echo:
		if game.difficulty == 0:
			match e.keycode:
				KEY_1: act({"type": "difficulty", "value": "easy"})
				KEY_2: act({"type": "difficulty", "value": "medium"})
				KEY_3: act({"type": "difficulty", "value": "insane"})
		else:
			match e.keycode:
				KEY_R: act({"type": "reset"})
				KEY_M, KEY_ESCAPE: act({"type": "switch"})
	elif e is InputEventMouseButton and e.pressed:
		if game.difficulty == 0:
			if e.button_index == MOUSE_BUTTON_LEFT:
				var rects := level_rects()
				for i in rects.size():
					if rects[i].has_point(e.position):
						act({"type": "difficulty", "value": LEVELS[i][0]})
			return
		var c := cell_at(e.position)
		if c.x < 0:
			return
		if e.button_index == MOUSE_BUTTON_LEFT:
			act({"type": "click", "button": "left", "x": c.x, "y": c.y})
		elif e.button_index == MOUSE_BUTTON_RIGHT:
			act({"type": "click", "button": "right", "x": c.x, "y": c.y})

func _draw() -> void:
	var f := ThemeDB.fallback_font
	draw_rect(Rect2(Vector2.ZERO, size), BG)
	if game.difficulty == 0:
		draw_string(f, Vector2(0, size.y / 2.0 - 110.0), "Mines", HORIZONTAL_ALIGNMENT_CENTER, size.x, 40, INK)
		var rects := level_rects()
		for i in rects.size():
			var r: Rect2 = rects[i]
			draw_rect(r, PANEL)
			draw_rect(r, HIDDEN_EDGE, false, 2.0)
			draw_string(f, r.position + Vector2(0, 28), "%d  %s" % [i + 1, LEVELS[i][1]], HORIZONTAL_ALIGNMENT_CENTER, r.size.x, 22, INK)
			draw_string(f, r.position + Vector2(0, 50), LEVELS[i][2], HORIZONTAL_ALIGNMENT_CENTER, r.size.x, 14, MUTED)
		return
	var o := board_origin()
	var width: float = Mines.COLS * CELL
	var status: String = game.status
	var status_color := INK
	if status == "You won! :D":
		status_color = WIN
	elif status == "Game over :(":
		status_color = BOOM
	draw_string(f, o + Vector2(0, -36), "Mines %d   Flags %d   Time %ds" % [game.total_mines, game.total_flags, game.elapsed_time], HORIZONTAL_ALIGNMENT_LEFT, -1, 18, INK)
	draw_string(f, o + Vector2(0, -36), status, HORIZONTAL_ALIGNMENT_RIGHT, width, 18, status_color)
	var lost: bool = game.gameover and status == "Game over :("
	for x in Mines.COLS:
		for y in Mines.ROWS:
			draw_cell(f, o + Vector2(x, y) * CELL, x, y, lost)
	draw_string(f, o + Vector2(0, Mines.ROWS * CELL + 26), "Left click opens, right click flags (or opens round a number), R new board, M menu", HORIZONTAL_ALIGNMENT_CENTER, width, 14, MUTED)

func draw_cell(f: Font, p: Vector2, x: int, y: int, lost: bool) -> void:
	var inner := Rect2(p + Vector2(1, 1), Vector2(CELL - 2, CELL - 2))
	var v: int = game.field[x][y]
	if game.revealed[x][y] == 1:
		draw_rect(inner, BOOM if v == -1 else OPEN)
		if v == -1:
			draw_mine(p)
		elif v > 0:
			draw_string(f, p + Vector2(0, CELL * 0.72), str(v), HORIZONTAL_ALIGNMENT_CENTER, CELL, 16, NUM_COLORS.get(v, INK))
		return
	draw_rect(inner, HIDDEN)
	draw_rect(Rect2(inner.position, Vector2(inner.size.x, 2)), HIDDEN_EDGE)
	if lost and v == -1:
		draw_rect(inner, MISSED)
		draw_mine(p)
	elif game.flags[x][y] == 1:
		draw_line(p + Vector2(9, 21), p + Vector2(9, 6), INK, 2.0)
		draw_colored_polygon(PackedVector2Array([p + Vector2(10, 6), p + Vector2(20, 10), p + Vector2(10, 14)]), FLAG)

func draw_mine(p: Vector2) -> void:
	var c := p + Vector2(CELL, CELL) / 2.0
	for i in 4:
		var a := i * PI / 4.0
		var d := Vector2(cos(a), sin(a)) * 8.0
		draw_line(c - d, c + d, BG, 2.0)
	draw_circle(c, 5.5, BG)
	draw_circle(c + Vector2(-2, -2), 1.6, Color.WHITE)
