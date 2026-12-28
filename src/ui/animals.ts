// The six painters. Their smock takes the player's color; .pupil and .arm are there to be animated.
const eye = (x: number, y: number, r = 8, p = 3.6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle class="pupil" cx="${x}" cy="${y}" r="${p}" fill="#1b1420"/>`;
export const ANIMALS: readonly { name: string; scarf: string; arm: string; art: string }[] = [
  { name: 'Fox', arm: '#ec7430', scarf: '#2f9c95', art: `
    <path d="M22 8L52 34L22 58Z" fill="#d9601f"/><path d="M98 8L68 34L98 58Z" fill="#b84a14"/><path d="M28 20L44 36L28 48Z" fill="#5a2413"/><path d="M92 20L76 36L92 48Z" fill="#5a2413"/>
    <path d="M60 22C32 22 16 44 20 62C26 84 48 98 60 106C72 98 94 84 100 62C104 44 88 22 60 22Z" fill="#ec7430"/>
    <path d="M60 22C88 22 104 44 100 62C94 84 72 98 60 106C78 84 80 50 60 22Z" fill="#cf5c1e"/>
    <path d="M20 62C26 84 48 98 60 106C72 98 94 84 100 62C84 60 70 72 60 84C50 72 36 60 20 62Z" fill="#fff3df"/>
    ${eye(43, 56)}${eye(77, 56)}<ellipse cx="60" cy="98" rx="8" ry="6" fill="#2a1520"/>` },
  { name: 'Crow', arm: '#39436b', scarf: '#c9264a', art: `
    <path d="M60 16C30 16 18 40 20 64C22 90 42 102 60 102S98 90 100 64C102 40 90 16 60 16Z" fill="#39436b"/>
    <path d="M60 16C90 16 102 40 100 64C98 90 78 102 60 102C84 84 86 40 60 16Z" fill="#283052"/>
    <path d="M22 24C30 2 84 -2 96 20C100 30 84 32 60 30C38 28 24 34 22 24Z" fill="#c9264a"/><path d="M58 6L64 -4" stroke="#c9264a" stroke-width="5" stroke-linecap="round"/>
    ${eye(42, 52, 10, 4.2)}${eye(78, 52, 10, 4.2)}<path d="M44 66C52 58 68 58 76 66L62 108Z" fill="#f0a92b"/><path d="M62 60C70 60 74 64 76 66L62 108Z" fill="#cf8714"/>` },
  { name: 'Toad', arm: '#9ab848', scarf: '#f5d36b', art: `
    <circle cx="32" cy="34" r="19" fill="#8aa53c"/><circle cx="88" cy="34" r="19" fill="#728b2c"/>
    <path d="M60 32C22 30 6 58 10 76C16 98 40 104 60 104S104 98 110 76C114 58 98 30 60 32Z" fill="#9ab848"/>
    <path d="M60 32C98 30 114 58 110 76C104 98 80 104 60 104C96 92 96 52 60 32Z" fill="#7d9832"/>
    <circle cx="26" cy="62" r="4" fill="#7d9832"/><circle cx="36" cy="54" r="3" fill="#7d9832"/><circle cx="92" cy="60" r="4" fill="#63792a"/>
    ${eye(32, 32, 12, 5)}${eye(88, 32, 12, 5)}<path d="M18 76C40 92 80 92 102 76" stroke="#3c4a14" stroke-width="4" fill="none" stroke-linecap="round"/>` },
  { name: 'Raccoon', arm: '#a5a2b0', scarf: '#e8536b', art: `
    <circle cx="26" cy="28" r="15" fill="#6d6a78"/><circle cx="94" cy="28" r="15" fill="#565363"/><circle cx="27" cy="30" r="7" fill="#2b2833"/><circle cx="93" cy="30" r="7" fill="#2b2833"/>
    <path d="M60 18C30 18 14 42 18 64C24 88 46 100 60 104C74 100 96 88 102 64C106 42 90 18 60 18Z" fill="#a5a2b0"/>
    <path d="M60 18C90 18 106 42 102 64C96 88 74 100 60 104C84 80 84 44 60 18Z" fill="#878494"/>
    <path d="M18 58C24 40 50 44 60 56C70 44 96 40 102 58C104 74 84 80 70 70C64 66 56 66 50 70C36 80 16 74 18 58Z" fill="#2b2833"/>
    <path d="M60 66C46 72 44 92 60 102C76 92 74 72 60 66Z" fill="#efe9e2"/>${eye(42, 60)}${eye(78, 60)}<ellipse cx="60" cy="86" rx="7" ry="5" fill="#1b1420"/>` },
  { name: 'Goose', arm: '#fbfaf5', scarf: '#fbe08a', art: `
    <path d="M40 104C40 84 34 74 34 50C34 22 46 8 62 8S90 22 90 48C90 74 82 84 82 104Z" fill="#fbfaf5"/>
    <path d="M62 8C80 8 90 22 90 48C90 74 82 84 82 104H66C80 70 80 30 62 8Z" fill="#d9dbe2"/>
    ${eye(48, 40, 8, 4)}${eye(76, 40, 8, 4)}<path d="M40 60C48 48 76 48 84 60C80 78 44 78 40 60Z" fill="#f08a24"/><path d="M42 62C54 68 70 68 82 62" stroke="#a8540c" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M62 10C50 -8 34 2 46 12C34 18 46 28 62 12C78 28 90 18 78 12C90 2 74 -8 62 10Z" fill="#e8536b"/>` },
  { name: 'Cat', arm: '#3a3743', scarf: '#2f8f4e', art: `
    <path d="M22 52L20 6L52 28Z" fill="#2c2a33"/><path d="M98 52L100 6L68 28Z" fill="#1e1c24"/><path d="M28 38L27 18L42 28Z" fill="#e79aa8"/><path d="M92 38L93 18L78 28Z" fill="#e79aa8"/>
    <path d="M60 24C32 24 16 44 18 66C20 90 42 102 60 102S100 90 102 66C104 44 88 24 60 24Z" fill="#3a3743"/>
    <path d="M60 24C88 24 104 44 102 66C100 90 78 102 60 102C86 84 86 44 60 24Z" fill="#2a2832"/>
    <ellipse cx="41" cy="58" rx="10" ry="11" fill="#d8ec7a"/><ellipse cx="79" cy="58" rx="10" ry="11" fill="#d8ec7a"/><ellipse class="pupil" cx="41" cy="58" rx="3" ry="8" fill="#16141b"/><ellipse class="pupil" cx="79" cy="58" rx="3" ry="8" fill="#16141b"/>
    <path d="M54 76H66L60 83Z" fill="#e79aa8"/><path d="M60 83C58 92 48 92 46 87M60 83C62 92 72 92 74 87" stroke="#e8e3ee" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M12 72L32 76M10 84L32 82M108 72L88 76M110 84L88 82" stroke="#cfc9d8" stroke-width="1.8" stroke-linecap="round"/>` },
];

const brushArm = (arm: string, color: string) => `<g class="arm"><path d="M104 150C112 132 104 120 92 112" stroke="${arm}" stroke-width="17" stroke-linecap="round" fill="none"/><path d="M90 116L62 84" stroke="#8a5a32" stroke-width="6" stroke-linecap="round"/><path d="M64 86L52 72C50 80 54 88 60 90Z" fill="${color}"/></g>`;
/** A face the player drew, in a frame of their color. */
export const drawnPortrait = (image: string, color: string) => `<svg class="animal" viewBox="-4 -12 128 152" role="img" aria-label="Own drawing"><rect y="20" width="120" height="120" rx="25" fill="${color}"/><image x="6" y="26" width="108" height="108" href="${image}"/>${brushArm(color, color)}</svg>`;

export function portrait(animal: number, color: string) {
  const a = ANIMALS[animal % ANIMALS.length]!, dark = `color-mix(in srgb, ${color} 76%, #000)`;
  return `<svg class="animal" viewBox="-4 -12 128 152" role="img" aria-label="${a.name}">
    <path d="M8 140C10 108 36 98 60 98S110 108 112 140Z" fill="${color}"/><path d="M70 98C94 100 110 110 112 140H84C86 122 82 108 70 98Z" style="fill:${dark}"/>
    <path d="M38 98C48 110 72 110 82 98L78 90H42Z" fill="${a.scarf}"/>${a.art}
    ${brushArm(a.arm, color)}</svg>`;
}
