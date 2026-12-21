/* Clothing brands the app knows by name, and the web addresses that identify them. */

(function (root) {
  // [brand name, domain fragments that identify it]
  const BRANDS = [
    ['Uniqlo', ['uniqlo.']], ['H&M', ['hm.com']], ['Zara', ['zara.com']], ['Old Navy', ['oldnavy.']], ['Banana Republic', ['bananarepublic.']],
    ['Athleta', ['athleta.']], ['Gap', ['gap.com', 'gap.co.']], ['Nike', ['nike.com']], ['Adidas', ['adidas.']], ["Levi's", ['levi.com', 'levis.']],
    ['J.Crew', ['jcrew.com']], ['Madewell', ['madewell.com']], ['Abercrombie & Fitch', ['abercrombie.com']], ['Hollister', ['hollisterco.com']],
    ['American Eagle', ['ae.com']], ['Lululemon', ['lululemon.']], ['Patagonia', ['patagonia.']], ['The North Face', ['thenorthface.']],
    ['Carhartt', ['carhartt.com']], ['Dickies', ['dickies.com']], ['Everlane', ['everlane.com']], ['ASOS', []], ['Shein', ['shein.com']],
    ['Mango', ['mango.com']], ['Massimo Dutti', ['massimodutti.com']], ['Pull&Bear', ['pullandbear.com']], ['Bershka', ['bershka.com']],
    ['COS', ['cos.com']], ['Arket', ['arket.com']], ['Muji', ['muji.']], ['Target', []], ['Amazon Essentials', []],
    ['Ralph Lauren', ['ralphlauren.']], ['Tommy Hilfiger', ['tommy.com']], ['Calvin Klein', ['calvinklein.']], ['Under Armour', ['underarmour.']],
    ['Puma', ['puma.com']], ['New Balance', ['newbalance.']], ['Champion', ['champion.com']], ['Columbia', ['columbia.com']], ['L.L.Bean', ['llbean.com']],
    ["Lands' End", ['landsend.com']], ['Eddie Bauer', ['eddiebauer.com']], ['Anthropologie', ['anthropologie.com']], ['Free People', ['freepeople.com']],
    ['Urban Outfitters', ['urbanoutfitters.com']], ['Aritzia', ['aritzia.com']], ['Reformation', ['thereformation.com']], ['Bonobos', ['bonobos.com']],
    ['Vuori', ['vuoriclothing.com', 'vuori.']], ['Alo Yoga', ['aloyoga.com']], ['Gymshark', ['gymshark.com']], ['Fabletics', ['fabletics.com']],
    ['Torrid', ['torrid.com']], ['Lane Bryant', ['lanebryant.com']], ['DXL', ['dxl.com']], ['Express', ['express.com']], ['Nordstrom', []],
    ["Macy's", []], ["Kohl's", []], ['Walmart', []], ['Costco', []], ['Primark', ['primark.com']],
    ['Next', ['next.co.uk']], ['Marks & Spencer', ['marksandspencer.com']], ['Boohoo', ['boohoo.com']], ['Fashion Nova', ['fashionnova.com']],
    ['Brandy Melville', ['brandymelville.com']], ['Aeropostale', ['aeropostale.com']], ['PacSun', ['pacsun.com']], ['Zumiez', ['zumiez.com']],
    ['Hugo Boss', ['hugoboss.com']], ['Lacoste', ['lacoste.com']], ['Brooks Brothers', ['brooksbrothers.com']], ['Suitsupply', ['suitsupply.com']],
    ['Wrangler', ['wrangler.com']], ['Lee', ['lee.com']], ['Skims', ['skims.com']], ['Spanx', ['spanx.com']], ['Quince', ['quince.com']],
  ];

  function brandFromHost(host) {
    const h = String(host || '').toLowerCase();
    // Shops that sell many brands have no address here, so the shopper names the brand.
    const hit = BRANDS.find(([, parts]) => parts.some((p) => `.${h}`.includes(`.${p}`)));
    return hit ? hit[0] : '';
  }

  const api = { BRAND_NAMES: BRANDS.map(([name]) => name).sort(), brandFromHost };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Brands = api;
})(typeof window !== 'undefined' ? window : globalThis);
