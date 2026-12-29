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

    controlLabel(selection, title) {
        const node = selection.node();
        const key = node.accessKeyLabel || node.accessKey;
        selection.attr("title", key ? `${title} [${key}]` : title)
            .attr("aria-label", title)
            .attr("aria-keyshortcuts", key);
    }
}
