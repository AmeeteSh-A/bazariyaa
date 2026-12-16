/** List-only normalization: never changes ordinary product searches. */
export function normalizeListLine(raw: string): {
    text: string;
    error?: string;
} {
    let text = raw.trim().replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, '').replace(/\bhalf\s+(?:a\s+)?(kilo(?:gram)?|litre|liter)\b/gi, '1/2 $1').replace(/\b(?:one|a)\s+(kilo(?:gram)?|litre|liter)\b/gi, '1 $1').replace(/\s+-\s+/g, ' ');
    // Never invent the size of a bunch; use an explicit retailer pack or weight.
    if (/\b\d+\s*bunch(?:es)?\b/i.test(text))
        return { text, error: 'Bunch size is retailer-specific. Specify weight or select an explicitly labelled bunch manually.' };
    const suffix = text.match(/^(.+?)\s+[x×]\s*(\d+)$/i);
    if (suffix)
        text = `${suffix[1]} ${suffix[2]} packs`;
    const bare = text.match(/^(\d+)\s+([\p{L}][\p{L}\s'-]*)$/u);
    if (bare && !/^(?:aed|kg|g|gm|ml|l|litres?|liters?|kilos?|kilograms?|grams?|pieces?|pcs?|dozens?|packs?|packets?|boxes?|bottles?|pouches?|tins?|cans?)\b/i.test(bare[2]))
        text = `${bare[2]} ${bare[1]} pc`;
    const eggs = text.match(/^(eggs?)\s*\((\d+)\)$/i);
    if (eggs)
        text = `${eggs[1]} ${eggs[2]} pc`;
    return { text };
}
