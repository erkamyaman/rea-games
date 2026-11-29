// 2048, written from games/2048/GAME.md. Plain C# with no UnityEngine types, so the Unity scene
// (Board2048.cs) and the headless runner (runner/) compile this same file. Kept to C# 9, the
// language version Unity 6 compiles.
using System;
using System.Collections.Generic;

namespace ReaGames
{
    public sealed class Game2048
    {
        public const int Size = 4;

        // Directions as the recording numbers them: 0 up, 1 right, 2 down, 3 left.
        static readonly int[] StepX = { 0, 1, 0, -1 };
        static readonly int[] StepY = { -1, 0, 1, 0 };

        readonly Func<double> random;

        // cells[x, y], x is the column and y the row (0 at the top), 0 = empty.
        readonly int[,] cells = new int[Size, Size];

        public long Score { get; private set; }
        public long Best { get; private set; }
        public bool Over { get; private set; }
        public bool Won { get; private set; }
        public bool KeptPlaying { get; private set; }
        public bool Terminated => Over || (Won && !KeptPlaying);

        public int this[int x, int y] => cells[x, y];

        // `random` returns numbers in [0, 1). A null `saved` starts a new game with two tiles.
        public Game2048(Func<double> random, SavedGame saved = null)
        {
            this.random = random ?? throw new ArgumentNullException(nameof(random));
            if (saved == null) NewGame();
            else Load(saved);
        }

        void Load(SavedGame saved)
        {
            for (int x = 0; x < Size; x++)
                for (int y = 0; y < Size; y++)
                    cells[x, y] = saved.Cells[x, y];
            Score = saved.Score;
            Over = saved.Over;
            Won = saved.Won;
            KeptPlaying = saved.KeepPlaying;
            Best = Math.Max(Best, Score);
        }

        void NewGame()
        {
            Array.Clear(cells, 0, cells.Length);
            Score = 0;
            Over = Won = KeptPlaying = false;
            SpawnTile();
            SpawnTile();
            Best = Math.Max(Best, Score);
        }

        // Clears the saved game and deals a new one. Best survives.
        public void Restart() => NewGame();

        // Hides the "you win" overlay. The grid stays and no tile is drawn.
        public void KeepPlaying() => KeptPlaying = true;

        // Returns true when the grid changed (and a tile was added).
        public bool Move(int direction)
        {
            if (direction < 0 || direction > 3) throw new ArgumentOutOfRangeException(nameof(direction));
            if (Terminated) return false;

            bool changed = false;
            var line = new int[Size];
            for (int lane = 0; lane < Size; lane++)
            {
                // Read the lane starting at the wall the tiles move toward.
                for (int i = 0; i < Size; i++)
                {
                    Cell(direction, lane, i, out int x, out int y);
                    line[i] = cells[x, y];
                }
                Collapse(line);
                for (int i = 0; i < Size; i++)
                {
                    Cell(direction, lane, i, out int x, out int y);
                    if (cells[x, y] != line[i]) changed = true;
                    cells[x, y] = line[i];
                }
            }
            if (!changed) return false;

            SpawnTile();
            if (!AnyMoveLeft()) Over = true;
            Best = Math.Max(Best, Score);
            return true;
        }

        // The cell `i` steps away from the wall in lane `lane`, for a move in `direction`.
        static void Cell(int direction, int lane, int i, out int x, out int y)
        {
            bool towardEnd = StepX[direction] + StepY[direction] > 0; // right or down: the wall is at Size - 1
            int along = towardEnd ? Size - 1 - i : i;
            if (StepX[direction] != 0) { x = along; y = lane; }
            else { x = lane; y = along; }
        }

        // Packs a lane against index 0. Equal neighbours merge once each, the pair nearest
        // the wall first, so 2 2 2 2 becomes 4 4 0 0 and 2 2 2 0 becomes 4 2 0 0.
        void Collapse(int[] line)
        {
            int write = 0;
            int pending = 0; // a tile waiting for a possible partner
            for (int read = 0; read < line.Length; read++)
            {
                int v = line[read];
                if (v == 0) continue;
                if (pending == 0) { pending = v; continue; }
                if (pending == v)
                {
                    int merged = v * 2;
                    line[write++] = merged;
                    Score += merged;
                    if (merged == 2048) Won = true;
                    pending = 0;
                }
                else
                {
                    line[write++] = pending;
                    pending = v;
                }
            }
            if (pending != 0) line[write++] = pending;
            while (write < line.Length) line[write++] = 0;
        }

        // The value is drawn before the place. Free cells are listed column by column, top to bottom.
        void SpawnTile()
        {
            var free = new List<int>(Size * Size);
            for (int x = 0; x < Size; x++)
                for (int y = 0; y < Size; y++)
                    if (cells[x, y] == 0) free.Add(x * Size + y);
            if (free.Count == 0) return;
            int value = random() < 0.9 ? 2 : 4;
            int pick = free[(int)Math.Floor(random() * free.Count)];
            cells[pick / Size, pick % Size] = value;
        }

        bool AnyMoveLeft()
        {
            for (int x = 0; x < Size; x++)
                for (int y = 0; y < Size; y++)
                {
                    int v = cells[x, y];
                    if (v == 0) return true;
                    if (x + 1 < Size && cells[x + 1, y] == v) return true;
                    if (y + 1 < Size && cells[x, y + 1] == v) return true;
                }
            return false;
        }
    }

    // A game saved by the original page: grid, score and flags.
    public sealed class SavedGame
    {
        public int[,] Cells = new int[Game2048.Size, Game2048.Size];
        public long Score;
        public bool Over;
        public bool Won;
        public bool KeepPlaying;
    }
}
