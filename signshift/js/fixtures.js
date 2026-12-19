// fixtures.js — the sample shift the board loads with, and the sample clips for the Sign tab.
// Everything here is labelled SAMPLE in the UI. Real notes added with IRIS 5 are tagged LIVE / BATCH.

export const SAMPLE_AUTHOR = 'Dana R.';

export const SAMPLE_NOTES = [
  {
    id: 'sample-1',
    text: 'Press 4 light curtain fault. The guard is off and lockout is applied. Maintenance tagged it out at 2:10. Do not run Press 4 until Dana signs off.',
    author: 'Dana R. · Night shift',
    enteredShift: 3,
    minutesAgo: 420,
    source: { kind: 'sample', model: 'iris.5.glance' },
    // Real Sign-Speak avatar output for this exact text (slg.3.md · v2-subject-1), generated 2026-12-19
    // with the same publishable demo key the page uses (a key sees only the jobs it created).
    // "Play in ASL" reuses this job instead of spending credits again.
    asl: {
      jobId: 'slggen_a58875dc2977496b9c2db8df4d12bdf9',
      text: 'Press 4 light curtain fault. The guard is off and lockout is applied. Maintenance tagged it out at 2:10. Do not run Press 4 until Dana signs off.',
      model: 'slg.3.md',
      avatar: 'v2-subject-1',
      durationSec: 11.225,
    },
  },
  {
    id: 'sample-2',
    text: 'OP-210 torque readings are drifting high on three out of twenty parts. We checked the socket and it is worn. Replacement is on order.',
    author: 'Dana R. · Night shift',
    enteredShift: 4,
    minutesAgo: 300,
    source: { kind: 'sample', model: 'iris.5.glance' },
    asl: {
      jobId: 'slggen_2818f16e28c64a38a02152dc7d0f2a45',
      text: 'OP-210 torque readings are drifting high on three out of twenty parts. We checked the socket and it is worn. Replacement is on order.',
      model: 'slg.3.md',
      avatar: 'v2-subject-1',
      durationSec: 9.5,
    },
  },
  {
    id: 'sample-3',
    text: 'Conveyor 2 is making a grinding noise near the drive. I greased the bearing and it is quieter for now. Keep watching it.',
    author: 'Luis M. · Night shift',
    enteredShift: 4,
    minutesAgo: 240,
    source: { kind: 'sample', model: 'iris.5.glance' },
    asl: {
      jobId: 'slggen_52994386f49c457e863bb496041822cd',
      text: 'Conveyor 2 is making a grinding noise near the drive. I greased the bearing and it is quieter for now. Keep watching it.',
      model: 'slg.3.md',
      avatar: 'v2-subject-1',
      durationSec: 9.125,
    },
  },
  {
    id: 'sample-4',
    text: 'Night shift ran 412 units, nine short of target because of the Press 4 stop.',
    author: 'Dana R. · Night shift',
    enteredShift: 4,
    minutesAgo: 180,
    source: { kind: 'sample', model: 'iris.5.glance' },
    asl: {
      jobId: 'slggen_1988d47f3fbc4df4a12e62e601d24d27',
      text: 'Night shift ran 412 units, nine short of target because of the Press 4 stop.',
      model: 'slg.3.md',
      avatar: 'v2-subject-1',
      durationSec: 5.775,
    },
  },
  {
    id: 'sample-5',
    text: 'Forklift charger 2 shows a ground fault. I tagged it out and moved the charger to bay 4. Fixed.',
    author: 'Luis M. · Night shift',
    enteredShift: 4,
    minutesAgo: 120,
    source: { kind: 'sample', model: 'iris.5.glance' },
    asl: {
      jobId: 'slggen_fd4b8eb6b7ce45beb012ab0dfea3cd5d',
      text: 'Forklift charger 2 shows a ground fault. I tagged it out and moved the charger to bay 4. Fixed.',
      model: 'slg.3.md',
      avatar: 'v2-subject-1',
      durationSec: 8.625,
    },
  },
];

/** Clips offered in the Sign tab. `url` clips go through the real API (IRIS 5). */
export const SAMPLE_CLIPS = [
  {
    id: 'explainer-30s',
    label: 'Sign-Speak hackathon explainer — first 30 s (Sign-Speak’s own clip, captioned with IRIS 5)',
    kind: 'url',
    file: 'samples/explainer-30s.mp4',
    model: 'iris.5.glance',
    hint: 'Sign language hackathon announcement; Sign-Speak',
    note: 'A real ASL clip from sign-speak.com/hackathon. IRIS 5 reads it in about 10 seconds.',
  },
  {
    id: 'handover-avatar',
    label: 'Avatar handover — Press 4 safety note, signed by the Sign-Speak avatar (slg.3)',
    kind: 'url',
    file: 'samples/handover-avatar.mp4',
    model: 'iris.5.glance',
    hint: 'Factory shift handover: Press 4 light curtain fault; guard off, lockout applied; do not run until Dana signs off',
    note: 'Generated with Sign-Speak slg.3.md (avatar v2-subject-1, job slggen_b78099af7f174124b753b225c0cb8b91). IRIS 5 reads the avatar’s ASL back to English.',
  },
  {
    id: 'scripted-handover',
    label: 'Scripted sample — a Press 4 safety handover, no API call (works without a key)',
    kind: 'fixture',
    text: 'Press 4 light curtain fault. The guard is off and lockout is applied. Maintenance tagged it out at 2:10. Do not run Press 4 until Dana signs off.',
    note: 'Plays the full flow without touching the API, so you can see the board before a key is connected.',
  },
];

/** Real slg.3 avatar output for the sample First 10 minutes brief (same publishable demo key). */
export const SAMPLE_BRIEF_ASL = {
  jobId: 'slggen_13986cff4fea4e4ab6ee1f27135600f2',
  avatar: 'v2-subject-1',
  text: 'First: Press 4 light curtain fault. Next: OP-210 torque readings are drifting high on three out of twenty parts. Next: Night shift ran 412 units, nine short of target because of the Press 4 stop. Next: Conveyor 2 is making a grinding noise near the drive.',
  durationSec: 20.125,
};

/** Used for the scripted demo when no API key is configured. */
export const SCRIPTED_LATENCY_MS = 1400;

export function buildSampleLedger(now = Date.now()) {
  return {
    currentShift: 4,
    shiftName: 'Line 3 · Assembly · Day shift',
    entries: SAMPLE_NOTES.map((n) => {
      const { minutesAgo, ...rest } = n;
      return {
        ...rest,
        createdAt: new Date(now - minutesAgo * 60000).toISOString(),
        ack: null,
        asl: rest.asl || null,
      };
    }),
  };
}
