// How much the picture has room for. The buffers are made once at these sizes, because making them bigger
// while the music plays would stall a frame. test/limits.test.mjs plays a very busy room and checks nothing
// overflows. garden.js decides how many plants there are.
export const OF_A_KIND = 700;      // plants of one kind
export const LIGHTS = 1700;        // pools, rings and shades on the ground (LIGHTS_PER_PLANT each, and some for notes)
export const LIGHTS_PER_PLANT = 2; // a pool and a shade; a vine's tip adds one more
export const VINES = 320;          // vines standing at once, from a pad's first touch until they have faded
export const VINE_POINTS = 80;     // the longest a vine can grow, in points
