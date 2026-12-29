export const EXPECTED_POSITIONS = 2000;

export default class Data {
    constructor(data, locale, origin = "web") {
        Object.assign(this, data);

        this._data = data;
        this._extraData = {};
        this._extraTrackColumns = {};
        this._extraArtistColumns = {};
        this.origin = origin;

        this.direction = this.reverse ? 1 : -1;
        this.front = this.positions.at(-1);
        this.end = this.positions[0];
        this.start = this.reverse ? this.end : this.front;

        this.fields = {
            position: {
                column: data.columns.position,
                track: true,
                artist: true,
                field: (_, i) => `${i}.`
            },
            artist: {
                column: data.columns.artist,
                track: "artist",
                artist: false,
                field: d => `${d.artist} (${d.year})`
            },
            title: {
                column: data.columns.title,
                track: "title",
                artist: "title",
                field: (d, i, keys) => `${d.title}${d.album_version ? " \u29be" : ""} (${this.formatRankChange(d, i)}${this.formatArtistChart(d, i, keys)})`
            },
            year: {
                column: data.columns.year,
                track: false,
                artist: "artist",
                field: d => d.year
            },
            current: {
                column: data.latest_year,
                track: data.year !== data.latest_year ? data.latest_year : false,
                artist: false,
                field: d => d[data.latest_year] || "\u2014"
            },
            timestamp: {
                column: data.columns.timestamp,
                track: "timestamp",
                artist: "timestamp",
                field: d => {
                    if (!d.timestamp) {
                        return "";
                    }
                    return !data.latest_year || data.year === data.latest_year ?
                        locale.formatTimeShort(new Date(d.timestamp)) :
                        locale.formatTimeLong(new Date(d.timestamp));
                }
            }
        };
        this.trackColumns = [];
        this.artistColumns = [];
        for (const [key, field] of Object.entries(this.fields)) {
            if (field.track === true || this.tracks[0][field.track]) {
                field.track = true;
                this.trackColumns.push(key);
            }
            else {
                field.track = false;
            }
            if (field.artist === true || this.tracks[0][field.artist]) {
                field.artist = true;
                this.artistColumns.push(key);
            }
            else {
                field.artist = false;
            }
            field.exists = field.track || field.artist;
        }
        this.visibleColumns = new Set(
            [...this.trackColumns, ...this.artistColumns]
        );
    }

    toJSON() {
        return this._data;
    }

    addExtraData(data) {
        this._extraData[`${data.getColumns()}`] = data;
        this.addExtraColumns(data);
    }

    addExtraColumns(data) {
        const key = `${data.getColumns()}`;
        if (this._extraTrackColumns[key]) {
            return;
        }

        const track = new Set(this.trackColumns);
        const trackColumns = data.trackColumns.filter(c => !track.has(c));
        this._extraTrackColumns[key] = new Set(trackColumns);
        this.trackColumns.push(...trackColumns);

        const artist = new Set(this.artistColumns);
        const artistColumns = data.artistColumns.filter(c => !artist.has(c))
        this._extraArtistColumns[key] = new Set(artistColumns);
        this.artistColumns.push(...artistColumns);
    }

    removeExtraData(data) {
        const key = `${data.getColumns()}`;
        if (!this._extraData[key]) {
            return false;
        }
        delete this._extraData[key];
        this.trackColumns = this.trackColumns.filter(c => !this._extraTrackColumns[key].has(c));
        this.artistColumns = this.artistColumns.filter(c => !this._extraArtistColumns[key].has(c));
        delete this._extraTrackColumns[key];
        delete this._extraArtistColumns[key];
        for (const value of Object.values(this._extraData)) {
            this.addExtraColumns(value);
        }
        return true;
    }

    getColumns() {
        return Object.entries(this.columns || {})
            .filter(([column, _]) => this.visibleColumns.has(column))
            .map(([_, value]) => value);
    }

    getField(field, pos, track = null, keys = null) {
        for (const data of Object.values(this._extraData)) {
            const result = data.getField(field, pos, null, keys);
            if (result !== "") {
                return result;
            }
        }
        if (!this.fields[field]?.exists) {
            return "";
        }
        return this.fields[field].field(
            track ?? this.tracks[pos],
            this.positions[pos],
            keys ?? this.keys[pos]
        );
    }

    getRawField(field, pos) {
        for (const data of Object.values(this._extraData)) {
            if (field in data.tracks[pos]) {
                return data.tracks[pos][field];
            }
        }
        return this.tracks[pos][field];
    }

    getCredits() {
        return [
            ...this.credits,
            ...Object.values(this._extraData)
                .filter(d => d.credits)
                .flatMap(d => d.credits)
        ];
    }

    findTrack(pos, field = "tracks") {
        return this[field][this.getPositionIndex(pos)];
    }

    getPositionIndex(pos) {
        return this.reverse ? this.tracks.length - pos : pos - 1;
    }

    formatRankChange(d, position) {
        const previousYear = this.year - 1;
        if (previousYear in d) {
            const previousPosition = d[previousYear];
            const diff = Math.abs(position - previousPosition);
            if (position < previousPosition) {
                return `\u25b2${diff}`;
            }
            if (position > previousPosition) {
                return `\u25bc${diff}`;
            }
            return "\u21c4";
        }
        for (let year = this.year - 2; year >= this.first_year; year--) {
            if (year in d) {
                return `\u27f2${year}`;
            }
        }
        return "\u2234";
    }

    formatArtistChart(d, position, keys) {
        const artistTracks = this.artists[d.max_artist_key] ?
            this.artists[d.max_artist_key] : this.artists[keys[0]?.[0]];
        if (artistTracks) {
            const artistPos = artistTracks.indexOf(position) + 1;
            return ` ${artistPos}/${artistTracks.length}`;
        }
        return "";
    }

    getWikiUrl(page) {
        return `${this.wiki_url}${encodeURIComponent(page.replaceAll(" ", "_"))}`;
    }
}
