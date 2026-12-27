# How the movements are made

One line of code describes one exercise: a few key poses, their timing, what the hands hold and which muscles work. The rest is calculated.

- `sets/*.py`: the exercises, grouped by movement.
- `flow.py`: turns key poses into motion. It keeps the balance over the feet, the hands on the bar, the feet on the floor, and hands and weights out of the body.
- `gear.py`, `shapes.py`: draw cables, bands, weights and simple benches around the finished movement.
- `gym.py`, `gym/`: put a machine from gym3d in place and move its parts along.
- `mistakes.py`: two or three common mistakes for every exercise, made from the correct form.
- `inside.py`: measures how deep a body goes into itself. The build eases a mistake back until the legs, trunk and arms no longer pass through each other, and prints `INTO` when that is not enough.
- `muscles.py`: the muscle areas on the skin.
- `names.txt`: the list of exercise names.

You need Python 3.10 or newer and numpy. Numba is optional: with it (`pip install numba`) a build is about three times as fast and gives the same movements; the first run compiles for a few seconds. Run everything from the top folder.

```bash
python3 motions/build.py barbell-squat   # make the clips of one or more exercises
python3 motions/build.py set:a_squat     # or of one file, or of all without a name
python3 motions/check.py barbell-squat   # body in equipment, hands in the body, floor, sliding feet
python3 motions/check.py wrong           # mistakes that push the body into equipment
python3 motions/hold.py                  # hands that let go of what they hold
```

The machines come from [gym3d](https://github.com/devteamdrew/gym3d).

This folder is the builder of [cihataykas/talktofit-3d-exercises](https://github.com/cihataykas/talktofit-3d-exercises) (MIT, see `LICENSE`), without the parts this page doesn't need. `make.py`, `look.html` and `own/` were added here.

## Exercises described in data

`make.py` makes an exercise from a JSON description instead of code: key poses in the same words, equipment from a fixed menu and two or three mistakes. The descriptions are in `own/`. It needs Google Chrome on a Mac for the pictures.

```bash
python3 motions/make.py find "band row"                    # existing exercises close to these words
python3 motions/make.py about cable-pallof-press           # one of them as a description
python3 motions/make.py make motions/own/walk.json /tmp/x  # build it there, with pictures
python3 motions/make.py add motions/own/walk.json /tmp/x   # put it into the page
```

Each description in `own/` names the pages its technique was checked against (`sources`). An exercise whose technique could not be confirmed has no animation. Nothing here is medical advice.
