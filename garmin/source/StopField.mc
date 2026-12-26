import Toybox.Activity;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Time;
import Toybox.WatchUi;

//! Shows the next water and grocery stop along the route.
class StopField extends WatchUi.DataField {
    private var _library as RouteLibrary;
    private var _finder as RouteFinder;
    private var _sync as RouteSync;
    private var _hasGps as Boolean = false;
    private var _water as [StopRow?, StopRow?] = [null, null];
    private var _food as [StopRow?, StopRow?] = [null, null];
    //! True when even the best shop will be closed when the rider gets there.
    private var _foodClosed as Boolean = false;
    //! Shows the name of a newly picked route for a while, so the rider can check it.
    private const NAME_S = 10;
    private var _namedId as String = "";
    private var _nameLeftS as Number = 0;

    public function initialize(library as RouteLibrary, finder as RouteFinder, sync as RouteSync) {
        DataField.initialize();
        _library = library;
        _finder = finder;
        _sync = sync;
    }

    public function compute(info as Activity.Info) as Void {
        _sync.tick();
        var location = info.currentLocation;
        if (location == null) {
            return;
        }
        _hasGps = true;
        var toGoM = info.distanceToDestination;
        if (toGoM != null && toGoM <= 0) {
            toGoM = null;
        }
        var deg = location.toDegrees();
        _finder.update(deg[0], deg[1], toGoM);
        var route = _finder.route();
        if (route != null) {
            if (!route.row[0].equals(_namedId)) {
                _namedId = route.row[0];
                _nameLeftS = NAME_S;
            } else if (_nameLeftS > 0) {
                _nameLeftS--;
            }
            var alongM = route.tracker.alongM();
            var minute = minuteOfWeek();
            var mPerMin = paceOf(info);
            _water = Stops.nextTwo(route.stops, Stops.WATER, alongM, minute, mPerMin);
            _food = Stops.nextTwo(route.stops, Stops.GROCERY, alongM, minute, mPerMin);
            var shop = _food[0];
            _foodClosed = shop != null && !Stops.openOnArrival(shop, alongM, minute, mPerMin);
        }
    }

    //! Counted from Sunday 00:00, in local time.
    private function minuteOfWeek() as Number {
        var now = Time.Gregorian.info(Time.now(), Time.FORMAT_SHORT);
        return ((now.day_of_week as Number) - 1) * 1440 + now.hour * 60 + now.min;
    }

    //! Metres per minute: the average of this ride, or 20 km/h until that says something.
    private function paceOf(info as Activity.Info) as Float {
        var speed = info.averageSpeed;
        var distance = info.elapsedDistance;
        if (speed == null || distance == null || distance < 3000 || speed < 2) {
            return 333.0;
        }
        return speed * 60;
    }

    public function onUpdate(dc as Dc) as Void {
        _sync.shown();
        var background = getBackgroundColor();
        var dark = background == Graphics.COLOR_BLACK;
        dc.setColor(background, background);
        dc.clear();

        var w = dc.getWidth();
        var h = dc.getHeight();
        if (_library.rows().size() == 0) {
            drawPairing(dc, w, h, dark);
        } else if (h >= 200) {
            var name = _nameLeftS > 0 && _finder.route() != null ? (_finder.route() as LoadedRoute).name : null;
            drawBlock(dc, Stops.WATER, name, _water, 0, 0, w, h / 2, dark);
            drawBlock(dc, Stops.GROCERY, null, _food, 0, h / 2, w, h - h / 2, dark);
        } else if (w >= 200) {
            drawBlock(dc, Stops.WATER, null, _water, 0, 0, w / 2, h, dark);
            drawBlock(dc, Stops.GROCERY, null, _food, w / 2, 0, w - w / 2, h, dark);
            dc.setColor(dark ? Graphics.COLOR_LT_GRAY : Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
            dc.drawLine(w / 2, 0, w / 2, h);
        } else {
            drawBlock(dc, Stops.WATER, null, _water, 0, 0, w, h, dark);
        }
    }

    //! Shown until the first routes arrive.
    private function drawPairing(dc as Dc, w as Number, h as Number, dark as Boolean) as Void {
        var big = w >= 200 && h >= 120;
        var small = big ? Graphics.FONT_SMALL : Graphics.FONT_XTINY;
        var top = drawBar(dc, "WHERE2STOP", Graphics.COLOR_DK_GRAY, 0, 0, w, small);
        var lines = big
            ? ["Code for the app:", shownCode(), _sync.status()]
            : [w >= 200 ? shownCode() : _sync.status()];
        var fonts = big ? [small, Graphics.FONT_LARGE, small] : [Graphics.FONT_SMALL];
        var y = (top + h) / 2;
        for (var i = 0; i < lines.size(); i++) {
            y -= dc.getFontHeight(fonts[i]) / 2;
        }
        dc.setColor(inkOn(dark), Graphics.COLOR_TRANSPARENT);
        for (var i = 0; i < lines.size(); i++) {
            dc.drawText(w / 2, y, fonts[i], fit(dc, lines[i], fonts[i], w - 8), Graphics.TEXT_JUSTIFY_CENTER);
            y += dc.getFontHeight(fonts[i]);
        }
    }

    private function shownCode() as String {
        var code = _library.pairCode();
        return code.substring(0, 5) + "-" + code.substring(5, 10);
    }

    private function inkOn(dark as Boolean) as Number {
        return dark ? Graphics.COLOR_WHITE : Graphics.COLOR_BLACK;
    }

    //! A coloured title bar. Returns where the space below it starts.
    private function drawBar(dc as Dc, title as String, color as Number, x as Number, y as Number,
                             w as Number, font as FontDefinition) as Number {
        var h = dc.getFontHeight(font) + 2;
        dc.setColor(color, color);
        dc.fillRectangle(x, y, w, h);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x + w / 2, y + 1, font, fit(dc, title, font, w - 16), Graphics.TEXT_JUSTIFY_CENTER);
        return y + h;
    }

    private function drawBlock(dc as Dc, type as Number, routeName as String?, next as [StopRow?, StopRow?],
                               x as Number, y as Number, w as Number, h as Number, dark as Boolean) as Void {
        var water = type == Stops.WATER;
        var title = water ? "WATER" : "FOOD";
        var color = water ? 0x0055AA : 0xAA5500;
        var route = _finder.route();
        if (route != null && route.tracker.isOffRoute()) {
            title = w >= 200 ? title + " - OFF ROUTE" : "OFF ROUTE";
            color = 0xAA0000;
        } else if (!water && next[0] != null && _foodClosed) {
            title = w >= 200 ? title + " - CLOSED" : "CLOSED";
            color = Graphics.COLOR_DK_GRAY;
        } else if (!water && next[0] != null && !Stops.hoursKnown(next[0] as StopRow)) {
            title = w >= 200 ? title + " - HOURS UNKNOWN" : title + " - HOURS?";
        } else if (routeName != null) {
            title = routeName;
        }
        var tall = h >= 120;
        var top = drawBar(dc, title, color, x, y, w, tall ? Graphics.FONT_SMALL : Graphics.FONT_XTINY);
        var space = y + h - top;
        var cx = x + w / 2;
        dc.setColor(inkOn(dark), Graphics.COLOR_TRANSPARENT);

        var stop = next[0];
        if (route == null || stop == null) {
            var font = tall && w >= 200 ? Graphics.FONT_LARGE : Graphics.FONT_SMALL;
            var middle = top + (space - dc.getFontHeight(font)) / 2;
            dc.drawText(cx, middle, font, missing(route), Graphics.TEXT_JUSTIFY_CENTER);
            // Without a route, show the code in case the rider wants to pair again.
            if (route == null && !water && tall && w >= 200) {
                var tiny = Graphics.FONT_XTINY;
                dc.drawText(cx, y + h - dc.getFontHeight(tiny) - 2, tiny, "code " + shownCode(), Graphics.TEXT_JUSTIFY_CENTER);
            }
            return;
        }

        var alongM = route.tracker.alongM();
        // What matters most comes first: how far off the water is, but which shop it is.
        var name = Stops.shownName(stop);
        var wide = tall && w >= 200;
        var detour = Stops.detour(stop, water && wide);
        // Only wide fields have room for the stop after this one.
        var after = "";
        if (wide) {
            var second = next[1];
            after = " · " + (second == null ? "last one" : "next " + Stops.formatM(Stops.reachM(second, alongM)));
        }
        var lines = water ? [detour, name + after] : [name, detour + after];
        if (!water && _foodClosed && wide) {
            lines[1] = detour + " · closed on arrival";
        }
        var arrows = water ? [Stops.arrow(stop), 0] : [0, Stops.arrow(stop)];

        var fonts = tall
            ? (wide ? [Graphics.FONT_MEDIUM, Graphics.FONT_SMALL] : [Graphics.FONT_SMALL, Graphics.FONT_XTINY])
            : [Graphics.FONT_XTINY, Graphics.FONT_XTINY];
        var linesH = dc.getFontHeight(fonts[0]) + dc.getFontHeight(fonts[1]);
        var count = 2;
        // The shortest fields only have room for the first line.
        if (linesH + dc.getFontHeight(Graphics.FONT_LARGE) > space + 2) {
            count = 1;
            linesH = dc.getFontHeight(fonts[0]);
        }
        var distance = Stops.formatM(Stops.reachM(stop, alongM));
        var numberFont = numberFontFor(dc, distance, w - 12, space - linesH);
        var at = top + (space - linesH - dc.getFontHeight(numberFont)) / 2;
        if (at < top) {
            at = top;
        }
        drawDistance(dc, distance, cx, at, numberFont);
        at += dc.getFontHeight(numberFont);
        for (var i = 0; i < count; i++) {
            drawLine(dc, lines[i], arrows[i], cx, at, fonts[i], w - 8);
            at += dc.getFontHeight(fonts[i]);
        }
    }

    private function missing(route as LoadedRoute?) as String {
        if (!_hasGps) {
            return "no GPS";
        }
        if (route == null) {
            return _finder.hasSearched() ? "no route here" : "finding route";
        }
        return "none left";
    }

    //! The largest font in which the distance fits.
    private function numberFontFor(dc as Dc, text as String, maxW as Number, maxH as Number) as FontDefinition {
        var fonts = [
            Graphics.FONT_NUMBER_THAI_HOT,
            Graphics.FONT_NUMBER_HOT,
            Graphics.FONT_NUMBER_MEDIUM,
            Graphics.FONT_NUMBER_MILD
        ];
        for (var i = 0; i < fonts.size(); i++) {
            if (dc.getFontHeight(fonts[i]) <= maxH && distanceWidth(dc, text, fonts[i]) <= maxW) {
                return fonts[i];
            }
        }
        return Graphics.FONT_LARGE;
    }

    private function distanceWidth(dc as Dc, text as String, font as FontDefinition) as Number {
        var split = text.find(" ") as Number;
        return dc.getTextWidthInPixels(text.substring(0, split) as String, font)
            + dc.getTextWidthInPixels(text.substring(split, text.length()) as String, Graphics.FONT_SMALL);
    }

    //! Number fonts have no letters, so the unit is drawn separately.
    private function drawDistance(dc as Dc, text as String, cx as Number, y as Number, font as FontDefinition) as Void {
        var split = text.find(" ") as Number;
        var number = text.substring(0, split) as String;
        var unitFont = Graphics.FONT_SMALL;
        var left = cx - distanceWidth(dc, text, font) / 2;
        dc.drawText(left, y, font, number, Graphics.TEXT_JUSTIFY_LEFT);
        var baseline = y + Graphics.getFontAscent(font) - Graphics.getFontAscent(unitFont);
        dc.drawText(left + dc.getTextWidthInPixels(number, font), baseline, unitFont,
            text.substring(split, text.length()) as String, Graphics.TEXT_JUSTIFY_LEFT);
    }

    //! A line of text with an arrow in front when the stop is to one side (-1 left, 1 right).
    private function drawLine(dc as Dc, text as String, arrow as Number, cx as Number, y as Number,
                              font as FontDefinition, maxW as Number) as Void {
        var size = arrow == 0 ? 0 : Graphics.getFontAscent(font) * 6 / 10;
        var gap = arrow == 0 ? 0 : 5;
        var shown = fit(dc, text, font, maxW - size - gap);
        var left = cx - (size + gap + dc.getTextWidthInPixels(shown, font)) / 2;
        if (arrow != 0) {
            var middle = y + dc.getFontHeight(font) / 2;
            var tip = arrow < 0 ? left : left + size;
            var back = arrow < 0 ? left + size : left;
            dc.fillPolygon([[tip, middle], [back, middle - size / 2], [back, middle + size / 2]]);
        }
        dc.drawText(left + size + gap, y, font, shown, Graphics.TEXT_JUSTIFY_LEFT);
    }

    private function fit(dc as Dc, text as String, font as FontDefinition, maxW as Number) as String {
        if (dc.getTextWidthInPixels(text, font) <= maxW) {
            return text;
        }
        var n = text.length() - 1;
        while (n > 1 && dc.getTextWidthInPixels(text.substring(0, n) + "...", font) > maxW) {
            n--;
        }
        return text.substring(0, n) + "...";
    }
}
