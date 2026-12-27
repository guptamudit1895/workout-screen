# workout-screen

A workout session as a page inside a Telegram chat. A coach bot sends a session with a **Start workout** button; the page shows each exercise in 3D with its sets, reps, weight and cue. You set what you really did on finger wheels, take an alternative, skip with a reason, and say how hard it was. At the end, one tap sends the results back to the bot.

[See an example](https://guptamudit1895.github.io/workout-screen/#demo)

- The plan travels in the link after the `#`, which a browser never sends to the web server. Nothing about you is stored in this repository or on the site: progress is kept on your phone only, and the results go to your own bot through Telegram (`sendData`).
- The formats of the plan and the results are at the top of [`src/session.js`](src/session.js).

## Build

```
npm install --ignore-scripts
npm test
npm run build
```

`docs/` is the site (GitHub Pages).

## Credits

- 3D player, exercise clips and form mistakes: [cihataykas/talktofit-3d-exercises](https://github.com/cihataykas/talktofit-3d-exercises) (MIT), in `src/player` (with small changes) and `docs/data`.
- The exercises marked "3D by" the coach are in `motions/own`, made with the same author's builder (`motions`, MIT).
- Equipment models: [devteamdrew/gym3d](https://github.com/devteamdrew/gym3d) (MIT).
- [three.js](https://threejs.org) (MIT).

Licence texts: [`docs/licenses.txt`](docs/licenses.txt). The rest is MIT too, see [`LICENSE`](LICENSE). Not medical advice.

## A fixed link

`#w.<gist>.<key>` opens a whole week from an unlisted gist (`week.json`), encrypted with AES-256-GCM. The key is only in the link, after the `#`, which a browser never sends. The page shows today's session, keeps the last copy for when there is no signal, and gives the results as text to paste in the chat. It doesn't need Telegram.
