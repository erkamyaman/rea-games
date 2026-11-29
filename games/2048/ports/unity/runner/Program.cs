// Runner protocol: a case on stdin, one line {"trace": [...], "tapeUsed": n} on stdout.
// dotnet ports/unity/runner/bin/Release/net10.0/game2048-runner.dll < case.json
using System;
using System.IO;
using System.Text;
using System.Text.Json;

namespace ReaGames
{
    static class Program
    {
        static int Main()
        {
            try { return Run(); }
            catch (Exception e)
            {
                // One line for verify, not a stack with this machine's paths and a 0xE0434352 exit code.
                Console.Error.WriteLine("runner: " + e.Message);
                return 1;
            }
        }

        static int Run()
        {
            // Read as UTF-8: Console.In uses the console code page, which on Windows is not UTF-8.
            string text;
            using (var stdin = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)))
                text = stdin.ReadToEnd();
            using var doc = JsonDocument.Parse(text);
            JsonElement c = doc.RootElement;

            JsonElement tape = c.GetProperty("tape");
            int used = 0;
            Func<double> random = () =>
            {
                if (used >= tape.GetArrayLength())
                    throw new InvalidOperationException("port asked for more random numbers than the original used");
                return tape[used++].GetDouble();
            };

            // A case without `initial` starts a new game, as the web runner does.
            var game = new Game2048(random, c.TryGetProperty("initial", out JsonElement initial) ? ReadSaved(initial) : null);

            using var stdout = Console.OpenStandardOutput();
            using (var w = new Utf8JsonWriter(stdout))
            {
                w.WriteStartObject();
                w.WriteStartArray("trace");
                WriteSnapshot(w, game);
                foreach (JsonElement input in c.GetProperty("inputs").EnumerateArray())
                {
                    string t = input.GetProperty("t").GetString();
                    switch (t)
                    {
                        case "move": game.Move(input.GetProperty("d").GetInt32()); break;
                        case "restart": game.Restart(); break;
                        case "keep": game.KeepPlaying(); break;
                        default: throw new InvalidDataException("unknown input \"" + t + "\"");
                    }
                    WriteSnapshot(w, game);
                }
                w.WriteEndArray();
                w.WriteNumber("tapeUsed", used);
                w.WriteEndObject();
            }
            stdout.WriteByte((byte)'\n');
            return 0;
        }

        // `initial` is null, or the original's saved game: grid.cells[x][y] holds a tile ({value}) or null.
        static SavedGame ReadSaved(JsonElement initial)
        {
            if (initial.ValueKind == JsonValueKind.Null) return null;
            var saved = new SavedGame();
            JsonElement columns = initial.GetProperty("grid").GetProperty("cells");
            for (int x = 0; x < Game2048.Size; x++)
                for (int y = 0; y < Game2048.Size; y++)
                {
                    JsonElement tile = columns[x][y];
                    saved.Cells[x, y] = tile.ValueKind == JsonValueKind.Null ? 0 : tile.GetProperty("value").GetInt32();
                }
            saved.Score = initial.GetProperty("score").GetInt64();
            saved.Over = initial.GetProperty("over").GetBoolean();
            saved.Won = initial.GetProperty("won").GetBoolean();
            saved.KeepPlaying = initial.GetProperty("keepPlaying").GetBoolean();
            return saved;
        }

        static void WriteSnapshot(Utf8JsonWriter w, Game2048 g)
        {
            w.WriteStartObject();
            w.WriteStartArray("grid");
            for (int x = 0; x < Game2048.Size; x++)
            {
                w.WriteStartArray();
                for (int y = 0; y < Game2048.Size; y++) w.WriteNumberValue(g[x, y]);
                w.WriteEndArray();
            }
            w.WriteEndArray();
            w.WriteNumber("score", g.Score);
            w.WriteBoolean("over", g.Over);
            w.WriteBoolean("won", g.Won);
            w.WriteBoolean("terminated", g.Terminated);
            w.WriteNumber("best", g.Best);
            w.WriteEndObject();
        }
    }
}
