// The sampled drum kits: six classic drum machines, made by tools/kits.mjs. Decoded off the drawing thread.
/** Every kit, or those named, as engine.kits wants them: Map(name → { drum: { buffer, gain } }). */
export async function loadKits(ac, only = null) {
  const get = async file => { const r = await fetch(`/kits/${file}`); if (!r.ok) throw new Error(`${file}: ${r.status}`); return r; };
  const [list, sounds] = await Promise.all([get('kits.json').then(r => r.json()), get('kits.bin').then(r => r.arrayBuffer())]);
  const decode = async ([drum, { at, size, gain }]) => [drum, { gain, buffer: await ac.decodeAudioData(sounds.slice(at, at + size)) }];
  const wanted = list.filter(k => !only || only.includes(k.name));
  return new Map(await Promise.all(wanted.map(async k => [k.name, Object.fromEntries(await Promise.all(Object.entries(k.drums).map(decode)))])));
}
