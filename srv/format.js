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
}
