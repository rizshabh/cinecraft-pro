/**
 * Cinematic shot library for the live Shot Guide.
 * Each shot has setup tips, timed steps shown during the take, a motion cue (arrow) and,
 * where the phone's sensors can judge it, a live metric with a target range.
 */
export type ShotMetric =
  | {kind: 'pan'; min: number; max: number}     // horizontal turn speed, °/s
  | {kind: 'tilt'; min: number; max: number}    // vertical turn speed, °/s
  | {kind: 'roll'; min: number; max: number}    // camera roll angle, ° (Dutch angle)
  | {kind: 'steady'; max: number}               // shake, °/s (lower is better)
  | {kind: 'none'};

export type ShotCue = 'forward' | 'backward' | 'left' | 'right' | 'up' | 'down' | 'orbit' | 'still' | 'whip';

export interface Shot {
  id: string;
  name: string;
  level: 'Easy' | 'Medium' | 'Pro';
  summary: string;
  why: string;
  setup: string[];
  steps: string[];
  cue: ShotCue;
  durationSec: number;
  metric: ShotMetric;
  /** Optional automatic zoom during the take (e.g. dolly zoom). */
  zoom?: {from: 'current'; factor: number};
  tip?: string;
}

export const SHOTS: Shot[] = [
  {
    id: 'push_in', name: 'Push In', level: 'Easy', cue: 'forward', durationSec: 6,
    summary: 'Walk slowly towards your subject.',
    why: 'Builds tension and draws the viewer into the moment.',
    setup: ['Frame your subject in the centre, a few steps away.', 'Hold the phone with both hands at chest height, elbows tucked in.'],
    steps: ['Start walking — heel to toe, tiny steps.', 'Keep the subject centred in the frame.', 'Slow down as you get close.', 'Stop smoothly and hold.'],
    metric: {kind: 'steady', max: 25},
    tip: 'Bend your knees slightly — they act as a stabiliser.',
  },
  {
    id: 'pull_out', name: 'Pull Out Reveal', level: 'Easy', cue: 'backward', durationSec: 6,
    summary: 'Start close, walk backwards to reveal the scene.',
    why: 'Reveals context — great for openings and endings.',
    setup: ['Start close on a detail or face.', 'Check the path behind you is clear.'],
    steps: ['Walk backwards slowly.', 'Let more of the scene appear.', 'Keep the horizon level.', 'Ease to a stop.'],
    metric: {kind: 'steady', max: 25},
  },
  {
    id: 'slow_pan', name: 'Slow Pan', level: 'Easy', cue: 'right', durationSec: 8,
    summary: 'Turn smoothly left-to-right across the scene.',
    why: 'Shows space and scale; the classic establishing move.',
    setup: ['Plant your feet; turn from the hips, not the wrists.', 'Start framed on the left edge of the scene.'],
    steps: ['Begin turning right — slow and even.', 'Keep the same speed all the way.', 'Keep the horizon level.', 'Ease out and hold the final frame.'],
    metric: {kind: 'pan', min: 4, max: 14},
    tip: 'Roughly 3 seconds for an object to cross the frame is a cinematic pace.',
  },
  {
    id: 'tilt_reveal', name: 'Tilt-Up Reveal', level: 'Easy', cue: 'up', durationSec: 5,
    summary: 'Start low (feet, ground) and tilt up to the subject.',
    why: 'Creates anticipation, then reveals who or what matters.',
    setup: ['Point the camera down at the ground or the subject’s feet.'],
    steps: ['Tilt up slowly.', 'Keep the move steady.', 'Land on the subject’s eyes / the key object.', 'Hold.'],
    metric: {kind: 'tilt', min: 4, max: 16},
  },
  {
    id: 'orbit', name: 'Orbit', level: 'Medium', cue: 'orbit', durationSec: 8,
    summary: 'Circle around the subject, keeping it centred.',
    why: 'Adds energy and a 3D feel — music videos and hero moments.',
    setup: ['Stand at arm’s length + one step from the subject.', 'Centre the subject; the grid helps.'],
    steps: ['Side-step around the subject.', 'Keep them in the centre of the frame.', 'Keep the same distance.', 'Finish facing the subject’s front.'],
    metric: {kind: 'pan', min: 8, max: 30},
    tip: 'Cross your feet as you walk sideways — it keeps the motion smooth.',
  },
  {
    id: 'tracking', name: 'Tracking Shot', level: 'Medium', cue: 'right', durationSec: 8,
    summary: 'Walk alongside a moving subject at the same speed.',
    why: 'Puts the viewer right next to the action.',
    setup: ['Walk parallel to your subject, 1–2 m away.', 'Frame them slightly off-centre, with space ahead of them.'],
    steps: ['Match their walking pace.', 'Keep the same distance.', 'Keep the phone level — don’t bob.', 'Let them walk out of frame or stop together.'],
    metric: {kind: 'steady', max: 30},
  },
  {
    id: 'low_hero', name: 'Low-Angle Hero', level: 'Easy', cue: 'still', durationSec: 5,
    summary: 'Camera near the ground, looking up at the subject.',
    why: 'Makes people and objects look powerful and larger-than-life.',
    setup: ['Hold the phone near knee or ground level.', 'Tilt up so the subject towers over the frame.'],
    steps: ['Hold perfectly still.', 'Let the subject move or speak.', 'Keep the horizon straight.'],
    metric: {kind: 'steady', max: 8},
  },
  {
    id: 'dutch', name: 'Dutch Angle', level: 'Easy', cue: 'still', durationSec: 5,
    summary: 'Tilt the camera 15–25° for unease or energy.',
    why: 'Signals tension, confusion or fun — use sparingly.',
    setup: ['Roll the phone sideways until the meter turns green.'],
    steps: ['Hold the tilted angle.', 'Keep it steady — only the angle is tilted.', 'Hold to the end.'],
    metric: {kind: 'roll', min: 15, max: 25},
  },
  {
    id: 'whip', name: 'Whip Pan Transition', level: 'Pro', cue: 'whip', durationSec: 3,
    summary: 'A very fast pan that blurs — cut here to the next scene.',
    why: 'The classic energetic transition between two clips.',
    setup: ['Frame your subject, then plan to whip right.', 'Repeat the same whip at the start of the next clip.'],
    steps: ['Hold 1 second…', 'WHIP right — fast!', 'Stop.'],
    metric: {kind: 'pan', min: 150, max: 1000},
    tip: 'Turn Motion-sharp exposure off in Settings if you want more blur.',
  },
  {
    id: 'dolly_zoom', name: 'Dolly Zoom (Vertigo)', level: 'Pro', cue: 'backward', durationSec: 5,
    summary: 'Walk backwards while the app zooms in — the background warps.',
    why: 'Hitchcock’s famous “vertigo” effect for shock or realisation.',
    setup: ['Frame the subject’s face in the centre, close.', 'The app will zoom in automatically during the take.'],
    steps: ['Walk backwards slowly…', 'Keep the face the same size.', 'Keep it centred.', 'Stop.'],
    metric: {kind: 'steady', max: 25},
    zoom: {from: 'current', factor: 2.5},
  },
  {
    id: 'rack_focus', name: 'Rack Focus', level: 'Medium', cue: 'still', durationSec: 5,
    summary: 'Shift focus from a near object to a far one.',
    why: 'Guides the viewer’s eye — the story moves with the focus.',
    setup: ['Open CINE, Rack row. Tap the near object, set A; tap the far one, set B.', 'Hold the phone still for the take.'],
    steps: ['Hold still on A…', 'Press PULL in the Cinema tools panel.', 'Let the focus land on B and hold.'],
    metric: {kind: 'steady', max: 8},
  },
  {
    id: 'lock_off', name: 'Locked-Off Shot', level: 'Easy', cue: 'still', durationSec: 6,
    summary: 'Absolutely still frame — let the action happen inside it.',
    why: 'Calm, confident, professional. Most of a film is shot like this.',
    setup: ['Lean on a wall or table, or brace your elbows on your body.', 'Compose with the grid.'],
    steps: ['Don’t move…', 'Breathe out slowly.', 'Hold to the end.'],
    metric: {kind: 'steady', max: 5},
  },
];
