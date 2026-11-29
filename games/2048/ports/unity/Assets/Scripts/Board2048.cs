// Playable 2048 in Unity: arrow keys / WASD move, R restarts, K keeps playing after 2048.
// The rules are Game2048.cs, the same file the headless runner checks. Drawn with IMGUI and
// read from IMGUI key events, so the scene needs no assets. IMGUI gets key events only when
// Active Input Handling is Input Manager (Old), as this project is set, or Both.
using System.Collections.Generic;
using ReaGames;
using UnityEngine;

public sealed class Board2048 : MonoBehaviour
{
    static readonly Color Background = Hex(0x14161c);
    static readonly Color Panel = Hex(0x20242e);
    static readonly Color Text = Hex(0xe8eaf0);
    static readonly Color BigTile = Hex(0xb48ead);
    static readonly Dictionary<int, Color> Tiles = new Dictionary<int, Color>
    {
        { 0, Hex(0x2b303c) }, { 2, Hex(0x3b4252) }, { 4, Hex(0x434c5e) }, { 8, Hex(0xd08770) },
        { 16, Hex(0xd9774f) }, { 32, Hex(0xe0613b) }, { 64, Hex(0xe84a2c) }, { 128, Hex(0xebcb8b) },
        { 256, Hex(0xe8c26a) }, { 512, Hex(0xe6b84a) }, { 1024, Hex(0xa3be8c) }, { 2048, Hex(0x88c0d0) },
    };

    Game2048 game;
    GUIStyle number, caption, overlay;

    void Awake()
    {
        // System.Random.NextDouble is in [0, 1), like Math.random. UnityEngine.Random.value can return 1.0,
        // which would pick one cell past the end of the free list.
        var rng = new System.Random();
        game = new Game2048(rng.NextDouble);
        var cam = Camera.main;
        if (cam != null)
        {
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = Background;
        }
    }

    void OnGUI()
    {
        Event e = Event.current;
        if (e.type == EventType.KeyDown && HandleKey(e.keyCode)) e.Use();
        if (e.type != EventType.Repaint) return;
        MakeStyles();

        float side = Mathf.Max(40f, Mathf.Min(Screen.width, Screen.height - 60f) * 0.9f);
        var board = new Rect((Screen.width - side) / 2f, (Screen.height - side) / 2f + 20f, side, side);
        float cell = side / Game2048.Size;
        float gap = Mathf.Max(4f, cell * 0.06f);

        caption.fontSize = Mathf.RoundToInt(Mathf.Clamp(side * 0.05f, 14f, 28f));
        GUI.Label(new Rect(board.x, board.y - caption.fontSize * 1.8f, side, caption.fontSize * 1.6f),
            "score " + game.Score + "   best " + game.Best, caption);

        Fill(board, Panel);
        number.fontSize = Mathf.RoundToInt(cell * 0.32f);
        for (int x = 0; x < Game2048.Size; x++)
            for (int y = 0; y < Game2048.Size; y++)
            {
                int v = game[x, y];
                var r = new Rect(board.x + x * cell + gap, board.y + y * cell + gap, cell - 2 * gap, cell - 2 * gap);
                Fill(r, Tiles.TryGetValue(v, out Color c) ? c : BigTile);
                if (v == 0) continue;
                int saved = number.fontSize;
                if (v >= 1024) number.fontSize = Mathf.RoundToInt(cell * (v >= 16384 ? 0.2f : 0.25f));
                number.normal.textColor = v >= 8 && v <= 64 || v > 2048 ? Color.white : v >= 128 ? Hex(0x222222) : Text;
                GUI.Label(r, v.ToString(), number);
                number.fontSize = saved;
            }

        if (game.Terminated)
        {
            Fill(board, new Color(0.08f, 0.09f, 0.11f, 0.82f));
            overlay.fontSize = Mathf.RoundToInt(Mathf.Clamp(side * 0.06f, 16f, 34f));
            GUI.Label(board, game.Over ? "Game over\nR restarts" : "You made 2048\nK keeps playing, R restarts", overlay);
        }
    }

    bool HandleKey(KeyCode key)
    {
        switch (key)
        {
            case KeyCode.UpArrow: case KeyCode.W: game.Move(0); return true;
            case KeyCode.RightArrow: case KeyCode.D: game.Move(1); return true;
            case KeyCode.DownArrow: case KeyCode.S: game.Move(2); return true;
            case KeyCode.LeftArrow: case KeyCode.A: game.Move(3); return true;
            case KeyCode.R: game.Restart(); return true;
            case KeyCode.K: game.KeepPlaying(); return true;
            default: return false;
        }
    }

    void MakeStyles()
    {
        if (number != null) return;
        number = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.MiddleCenter, fontStyle = FontStyle.Bold };
        caption = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.LowerLeft };
        caption.normal.textColor = Text;
        overlay = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.MiddleCenter, fontStyle = FontStyle.Bold, wordWrap = true };
        overlay.normal.textColor = Text;
    }

    static void Fill(Rect r, Color c)
    {
        Color old = GUI.color;
        GUI.color = c;
        GUI.DrawTexture(r, Texture2D.whiteTexture);
        GUI.color = old;
    }

    static Color Hex(int rgb) => new Color(((rgb >> 16) & 0xff) / 255f, ((rgb >> 8) & 0xff) / 255f, (rgb & 0xff) / 255f);
}
