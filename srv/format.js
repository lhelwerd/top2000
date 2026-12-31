export const sep = "\u00a0\u2014\u00a0";

export default class Format {
    constructor(state) {
        this.state = state;
    }

    track(position, d = null) {
        if (d === null) {
            d = this.state.data.findTrack(position);
        }
        return `${position}. ${d.artist} (${d.year})${sep}${d.title}`;
    }

    tabUrl(d, tab, { original = null, extra = null } = {}) {
        const latestYear = Number.isInteger(original) ? Number(original) :
            this.state.data.latest_year || this.state.data.year;
        const activeYear = this.state.data.year === latestYear ? "" :
            `/${this.state.data.year}`;
        const suffix = extra !== null ? `/${extra}` : '';
        if (tab?.year) {
            return `#/${d}${suffix}`;
        }
        if (!tab?.activate || !original) {
            return `#/${d}${activeYear}${suffix}`;
        }
        return `#/${d}/${original}${activeYear}${suffix}`;
    }

    _asNumber(value, fallback) {
        return Number(value) || fallback;
    }

    extractHash(hash) {
        const found = /^#\/(?<tab>[a-z]+|\d{4})(?:\/(?<original>[a-z][^/]+))?(?:\/(?<originalYear>\d{4}))?(?:\/(?<extra>[^/]+))?/.exec(hash);
        const activeId = this._asNumber(found?.groups?.tab, found?.groups?.tab);
        return {
            tab: activeId,
            year: this._asNumber(activeId, Number(found?.groups?.originalYear)),
            original: found?.groups?.original,
            extra: found?.groups?.extra || found?.groups?.originalYear
        };
    }

    controlLabel(selection, title) {
        const node = selection.node();
        const key = node.accessKeyLabel || node.accessKey;
        selection.attr("title", key ? `${title} [${key}]` : title)
            .attr("aria-label", title)
            .attr("aria-keyshortcuts", key);
    }
}
