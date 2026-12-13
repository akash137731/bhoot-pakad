<div align="center">

# 🎮 Akash Sharma Games

**Desi browser games you can play with friends — no download, no login.**
Free, open source, and made in India 🇮🇳

[![Play Ludo](https://img.shields.io/badge/▶_Play-Ludo_Dhamaal-ff9800?style=for-the-badge)](https://bhoot-pakad.onrender.com/ludo/)
[![Play Cricket](https://img.shields.io/badge/▶_Play-Gully_Cricket-4caf50?style=for-the-badge)](https://bhoot-pakad.onrender.com/cricket/)
[![Play Bhoot Pakad](https://img.shields.io/badge/▶_Play-Bhoot_Pakad-7e57c2?style=for-the-badge)](https://bhoot-pakad.onrender.com/)

⭐ **If you enjoy a game, please star this repo — it really helps!** ⭐

</div>

> First load can take ~40 seconds (free server waking up). After that it's instant.

---

## 🎲 Ludo Dhamaal

<img src="docs/ludo-dhamaal.gif" width="340" align="right" alt="Ludo Dhamaal cut scenes">

Ludo for your friend group, with **truly fair dice** and **17 funny ways to cut a goti** — chappal, egg, danda, lightning, UFO, rocket, a charging cow…

- 👥 **2 to 6 players** — online room (share a code on WhatsApp) or pass-and-play on one phone
- 🎲 **Fair dice** — server-side crypto random, no "rigged" streaks
- 🤝 **Team mode** — 2 vs 2, 3 vs 3, 2v2v2, with optional *friendly kill*
- 🛡️ **Jodi safe** — two gotis together can't be cut
- 🏆 **Win/loss record** saved by name, funny winner voice lines
- ⚡ Goti opens on 1 or 6, optional "one goti already out"

<br clear="right">

## 🏏 Gully Cricket

<img src="docs/gully-cricket.gif" width="420" alt="Gully Cricket gameplay">

3D street cricket — hit sixes into the neighbour's window and hear aunty scold you 😅

- 1 vs 1 or 2 vs 2 teams, online or vs computer
- Pace, swing and spin bowling · defend, loft and power shots
- 4 maps: street, rooftop, park, beach
- Best-of-3 series, personal records, live commentary and funny six replays

## 👻 Bhoot Pakad

<img src="docs/bhoot-pakad.gif" width="400" alt="Bhoot Pakad gameplay">

Multiplayer ghost-catching game in a dark haunted house. Use your torch, find the bhoot before it finds you!

---

## 🛠️ Tech

- Plain **JavaScript** + **Canvas 2D** (Ludo) and **three.js** (Gully Cricket)
- **Node.js** WebSocket server (`ws`) for online rooms, hosted free on Render
- Sounds are synthesised with WebAudio; voice lines made with Google AI Studio TTS
- Built with the help of AI (Claude) — design, code and testing

### Run it yourself

```bash
git clone https://github.com/akash137731/bhoot-pakad.git
cd bhoot-pakad/server && npm install && cd ..
node server/server.mjs        # → http://localhost:8790
```

| Path | Game |
|---|---|
| `/ludo/` | Ludo Dhamaal |
| `/cricket/` | Gully Cricket |
| `/` | Bhoot Pakad |

Health check: `/health` · WebSocket: `/ws` · Port: `PORT` env (default 8790)

## 🤝 Contributing

Ideas, bug reports and pull requests are welcome! Check the [issues](https://github.com/akash137731/bhoot-pakad/issues) — ones marked **good first issue** are easy to start with.

## 📄 License

[MIT](LICENSE) © 2026 Akash Sharma — free to play, learn from and remix.
