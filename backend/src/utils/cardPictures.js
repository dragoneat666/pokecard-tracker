// utils/cardPictures.js
//
// The bigger version of a card's picture (the stored one is 200 px wide), for
// the Card Browser's hover preview and the card page. Both picture hosts have
// larger sizes of the same file, named differently; any other address is
// given back as it is.
export function largePicture(url) {
  if (/^https:\/\/tcgplayer-cdn\.tcgplayer\.com\/product\/\d+_200w\.jpg$/.test(url)) {
    return url.replace(/_200w\.jpg$/, '_in_1000x1000.jpg');
  }
  if (/^https:\/\/cdn\.tcgtracking\.com\/product\/\d+_200w\.jpg$/.test(url)) {
    return url.replace(/_200w\.jpg$/, '_1000w.jpg');
  }
  return url;
}
