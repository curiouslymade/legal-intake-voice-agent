import { randomInt } from "node:crypto";

// Three ordinary words that a caller can remember, such as "amber river
// lantern". They say them when they ring back, from any number. The words are
// short, common and sound unlike each other, so speech recognition gets them
// right. 256 words make about 16.7 million references.
export const REFERENCE_WORDS = `
acorn amber anchor apple arrow autumn badger bakery balloon bamboo banjo barley
basket beacon beaver berry biscuit blanket blossom bonfire bottle bramble breeze brick
bridge bronze bucket bugle butter button cabin cactus camel candle canoe canyon
carpet carrot castle cedar cellar cherry chimney cider circus citrus clover cobalt
coconut comet copper coral cotton cradle crayon cricket crystal cupboard daisy desert
dolphin donkey dragon drum eagle easel ember falcon feather fennel fern ferry
fiddle flannel flute forest fossil fountain fox garden garnet ginger glacier goose
granite grape gravel guitar hammer harbour harvest hazel heather hedge heron hill
honey hornet island ivory jacket jasmine jelly jigsaw kettle kitten koala ladder
lagoon lantern lava lemon lily linen lion lobster locket magnet mango maple
marble meadow melon mermaid meteor mint mitten monkey moose mountain muffin mushroom
nectar needle nutmeg oak oasis ocean olive onion orange orchard otter owl
paddle palace panda paper parrot peach peanut pebble pelican pencil pepper pigeon
pillow pine pirate planet plum pocket pony poppy potato puffin pumpkin quartz
quill rabbit radish rainbow raven ribbon river robin rocket rose ruby saddle
saffron salmon sapphire satin scarf seagull shadow shell silver sketch sleigh snail
sorrel spider spinach sponge squirrel stable starling stone storm sugar summit sunset
swan teapot thistle thunder tiger timber toffee tomato tortoise trumpet tulip tunnel
turnip velvet violet violin volcano wagon walnut walrus wasp water whale whistle
willow window winter wizard wolf yogurt zebra zigzag apricot beetle cobble daffodil
kite lake moon nest oyster pear prawn reef shrimp sparrow tractor trolley umbrella vase yacht wheat
`.trim().split(/\s+/);

const KNOWN = new Set(REFERENCE_WORDS);

export function newReference() {
  return Array.from({ length: 3 }, () => REFERENCE_WORDS[randomInt(REFERENCE_WORDS.length)]).join(" ");
}

// The reference in what somebody said, such as "Yes, it's Amber, rivers,
// lantern." Plurals count. Empty if there are not three known words in a row.
export function findReference(said = "") {
  const words = String(said)
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
    .map((word) => (KNOWN.has(word) ? word : KNOWN.has(word.replace(/e?s$/, "")) ? word.replace(/e?s$/, "") : word));
  for (let i = 0; i + 3 <= words.length; i++) {
    const three = words.slice(i, i + 3);
    if (three.every((word) => KNOWN.has(word))) return three.join(" ");
  }
  return "";
}
