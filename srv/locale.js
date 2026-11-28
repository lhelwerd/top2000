import * as d3 from "d3";
import en from "d3-time-format/locale/en-GB" with { type: "json" };
import nl from "d3-time-format/locale/nl-NL" with { type: "json" };
import messages from "./messages.json" with { type: "json" };

export default class Locale {
    constructor(language = "nl") {
        this._language = language;
        this.updateLocale();
    }

    message(group, key, fallback = "") {
        return messages[this._language]?.[group]?.[key] || fallback;
    }

    updateLocale() {
        this.time = d3.timeFormatLocale(this._language === "nl" ? nl : en);
        this.formatTimeShort = this.time.format("%d-%m %H:%M");
        this.formatTimeLong = this.time.format("%d-%m-'%y %H:%M");
        this.formatYear = this.time.format("'%y");
        this.formatTimerLong = this.time.utcFormat("%-j:%X");
        this.formatTimerShort = this.time.utcFormat("%X");
        this.formatDate = this.time.format("%-d %B %Y");
    }

    get code() {
        return this._language;
    }

    set code(language) {
        this._language = language;
        this.updateLocale();
    }
}
