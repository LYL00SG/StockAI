// Adds a computer voiceover to the silent demo video, timed to the captions.
//   node scripts/demo-video/voiceover.mjs <cues.json> <silent.mp4> <out.mp4> [--voice Zira|David] [--workdir <dir>] [--measure]
//
// <cues.json> is written by record.mjs (when each caption and card appeared, in video seconds).
// Uses the offline Windows voices (System.Speech), so it needs no network and no account. --measure only
// synthesises the lines and prints how long each runs against the room its scene gives it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const MEASURE = args.includes('--measure');
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--measure'));
const [cuesPath, silentPath, outPath] = positional;
if (!cuesPath || (!MEASURE && (!silentPath || !outPath))) {
  console.error('usage: node scripts/demo-video/voiceover.mjs <cues.json> <silent.mp4> <out.mp4> [--voice Zira|David] [--workdir <dir>] [--measure]');
  process.exit(1);
}
const VOICES = { Zira: 'Microsoft Zira Desktop', David: 'Microsoft David Desktop' };
const voice = VOICES[flag('voice', 'Zira')];
if (!voice) {
  console.error('--voice must be Zira or David');
  process.exit(1);
}
const WORK = resolve(flag('workdir', join(process.cwd(), 'demo-voiceover-work')));
mkdirSync(WORK, { recursive: true });

// What is said, keyed by the caption (or card) it accompanies. Keep every claim true of the app.
const NARRATION = [
  { cue: 'card:title', lead: 1.0, text: 'Meet StockAI. A calm short list for casual traders.' },
  { cue: 'card:problem', lead: 0.7, text: 'Too many stocks. Too many numbers. And still no decision.' },
  { cue: 'Open StockAI. See what changed since your last visit.', lead: 0.3, text: 'Open StockAI, and see what changed since your last visit.' },
  { cue: 'Your holdings, next to the market.', lead: 0.3, text: 'Your holdings, shown next to the market.' },
  { cue: 'Every stock gets one label and one plain reason.', lead: 0.3, text: 'Every stock gets one label, and one plain reason.' },
  { cue: 'Tap a stock to see its price history.', lead: 0.3, text: 'Tap any stock to see its price history.' },
  { cue: 'Set a budget and a risk level.', lead: 0.3, text: 'Set a budget, and a risk level.' },
  { cue: 'Get a portfolio that never goes over your budget.', lead: 0.3, text: 'Then get a portfolio that never goes over your budget.' },
  { cue: 'Record what you did. See whether following the advice paid off.', lead: 0.3, text: 'Record what you actually did, and see whether following the advice paid off.' },
  { cue: 'See what each choice would have returned.', lead: 0.3, text: 'For each recommendation, see what each choice would have returned.' },
  { cue: 'Easy on the eyes, day or night.', lead: 0.3, text: "And it's easy on the eyes, day or night." },
  { cue: 'card:outro', lead: 1.2, text: 'Decide with a calm short list. StockAI. Educational tool, not financial advice.' },
];

const TTS_PS1 = `param([string]$Voice, [int]$Rate, [string]$TextFile, [string]$OutFile)
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice($Voice)
$s.Rate = $Rate
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(24000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile($OutFile, $fmt)
$s.Speak([IO.File]::ReadAllText($TextFile))
$s.Dispose()
`;
writeFileSync(join(WORK, 'tts.ps1'), TTS_PS1);

const run = (cmd, argv, opts = {}) => {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
};
const duration = (file) => Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).trim());

const cues = JSON.parse(readFileSync(cuesPath, 'utf8'));
const cueTime = new Map(cues.map((c) => [c.name, c.t]));

// 1. Synthesise and trim leading/trailing silence so each line starts exactly when asked.
const lines = NARRATION.map((n, i) => {
  const t = cueTime.get(n.cue);
  if (t === undefined) throw new Error(`no cue named "${n.cue}" in ${cuesPath}`);
  const base = join(WORK, `line${String(i + 1).padStart(2, '0')}`);
  writeFileSync(`${base}.txt`, n.text);
  run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(WORK, 'tts.ps1'), '-Voice', voice, '-Rate', '0', '-TextFile', `${base}.txt`, '-OutFile', `${base}.raw.wav`]);
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04';
  run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', `${base}.raw.wav`, '-af', `${trim},areverse,${trim},areverse`, `${base}.wav`]);
  return { ...n, file: `${base}.wav`, dur: duration(`${base}.wav`), start: t + n.lead };
});

// 2. Does each line fit before the next scene starts?
const times = [...cueTime.values()].sort((a, b) => a - b);
let overruns = 0;
console.error(`voice: ${voice}`);
for (const l of lines) {
  const next = times.find((t) => t > cueTime.get(l.cue) + 0.01) ?? Infinity;
  const end = l.start + l.dur;
  const room = next - end;
  const flagText = room < 0.15 ? '  <-- OVERRUNS / TIGHT' : '';
  if (room < 0.15) overruns++;
  console.error(`  ${l.start.toFixed(1).padStart(5)}s  ${l.dur.toFixed(1).padStart(4)}s  room ${Number.isFinite(room) ? room.toFixed(1).padStart(5) : '  end'}s  ${l.cue.slice(0, 48)}${flagText}`);
}
if (MEASURE) {
  console.error(overruns ? `${overruns} line(s) too long for their scene: lengthen those scenes in record.mjs or shorten the text.` : 'all lines fit.');
  process.exit(overruns ? 2 : 0);
}
if (overruns) console.error(`warning: ${overruns} line(s) run into the next scene.`);

// 3. Mix the lines onto a silent track at their start times and mux with the untouched video stream.
const videoDur = duration(silentPath);
const inputs = lines.flatMap((l) => ['-i', l.file]);
const delays = lines.map((l, i) => `[${i + 1}:a]adelay=${Math.round(l.start * 1000)}:all=1[a${i}]`).join(';');
const mix = `${lines.map((_, i) => `[a${i}]`).join('')}amix=inputs=${lines.length}:normalize=0:duration=longest,loudnorm=I=-16:TP=-1.5:LRA=7,apad[aout]`;
run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', silentPath, ...inputs, '-filter_complex', `${delays};${mix}`, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', String(videoDur), '-movflags', '+faststart', resolve(outPath)]);
console.error(`wrote ${resolve(outPath)} (${videoDur.toFixed(1)}s, voice ${voice})`);
