import Toybox.Activity;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

//! Shows the next water and grocery stop along the route.
class StopField extends WatchUi.DataField {
    private var _library as RouteLibrary;
    private var _finder as RouteFinder;
    private var _sync as RouteSync;
    private var _hasGps as Boolean = false;
    private var _water as [StopRow?, StopRow?] = [null, null];
    private var _food as [StopRow?, StopRow?] = [null, null];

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
            _water = Stops.nextTwo(route.stops, Stops.WATER, route.tracker.alongM());
            _food = Stops.nextTwo(route.stops, Stops.GROCERY, route.tracker.alongM());
        }
    }

    public function onUpdate(dc as Dc) as Void {
        var background = getBackgroundColor();
        var dark = background == Graphics.COLOR_BLACK;
        dc.setColor(background, background);
        dc.clear();

        var w = dc.getWidth();
        var h = dc.getHeight();
        if (_library.rows().size() == 0) {
            drawPairing(dc, w, h, dark);
        } else if (h >= 200) {
            drawBlock(dc, "WATER", _water, 0, 0, w, h / 2, dark);
            drawBlock(dc, "FOOD", _food, 0, h / 2, w, h - h / 2, dark);
            line(dc, 0, h / 2, w, h / 2, dark);
            drawFooter(dc, w, h, dark);
        } else if (w >= 200) {
            drawBlock(dc, "WATER", _water, 0, 0, w / 2, h, dark);
            drawBlock(dc, "FOOD", _food, w / 2, 0, w - w / 2, h, dark);
            line(dc, w / 2, 0, w / 2, h, dark);
        } else {
            drawBlock(dc, "WATER", _water, 0, 0, w, h, dark);
        }
    }

    private function line(dc as Dc, x1 as Number, y1 as Number, x2 as Number, y2 as Number, dark as Boolean) as Void {
        dc.setColor(dark ? Graphics.COLOR_LT_GRAY : Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawLine(x1, y1, x2, y2);
    }

    //! Shown until the first routes arrive.
    private function drawPairing(dc as Dc, w as Number, h as Number, dark as Boolean) as Void {
        var big = w >= 200 && h >= 120;
        var small = big ? Graphics.FONT_SMALL : Graphics.FONT_XTINY;
        var lines = big
            ? ["Where2Stop code", shownCode(), _sync.status()]
            : ["Where2Stop", w >= 200 ? shownCode() : _sync.status()];
        var fonts = [small, big ? Graphics.FONT_LARGE : Graphics.FONT_SMALL, small];
        var y = h / 2;
        for (var i = 0; i < lines.size(); i++) {
            y -= dc.getFontHeight(fonts[i]) / 2;
        }
        dc.setColor(dark ? Graphics.COLOR_WHITE : Graphics.COLOR_BLACK, Graphics.COLOR_TRANSPARENT);
        for (var i = 0; i < lines.size(); i++) {
            dc.drawText(w / 2, y, fonts[i], lines[i], Graphics.TEXT_JUSTIFY_CENTER);
            y += dc.getFontHeight(fonts[i]);
        }
    }

    private function shownCode() as String {
        var code = _library.pairCode();
        return code.substring(0, 5) + "-" + code.substring(5, 10);
    }

    //! The route in use, so the rider can check it. Without one, the code for pairing again.
    private function drawFooter(dc as Dc, w as Number, h as Number, dark as Boolean) as Void {
        var route = _finder.route();
        var text = route != null ? route.name : "code " + shownCode();
        var font = Graphics.FONT_XTINY;
        dc.setColor(dark ? Graphics.COLOR_LT_GRAY : Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(w / 2, h - dc.getFontHeight(font) - 2, font, fit(dc, text, font, w - 24), Graphics.TEXT_JUSTIFY_CENTER);
    }

    private function drawBlock(dc as Dc, title as String, next as [StopRow?, StopRow?],
                               x as Number, y as Number, w as Number, h as Number, dark as Boolean) as Void {
        var center = Graphics.TEXT_JUSTIFY_CENTER;
        var cx = x + w / 2;
        var ink = dark ? Graphics.COLOR_WHITE : Graphics.COLOR_BLACK;
        var accent = title.equals("WATER")
            ? (dark ? 0x55AAFF : 0x0055AA)
            : (dark ? 0xFFAA00 : 0xAA5500);
        var labelFont = h >= 120 ? Graphics.FONT_SMALL : Graphics.FONT_XTINY;

        var route = _finder.route();
        if (route != null && route.tracker.isOffRoute()) {
            title = "OFF ROUTE";
            accent = dark ? 0xFF5555 : 0xAA0000;
        }
        dc.setColor(accent, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, y + 2, labelFont, title, center);
        var top = y + 2 + dc.getFontHeight(labelFont);
        dc.setColor(ink, Graphics.COLOR_TRANSPARENT);

        var stop = next[0];
        if (route == null || stop == null) {
            var text = "none left";
            if (!_hasGps) {
                text = "no GPS";
            } else if (route == null) {
                text = _finder.route() == null && _finder.hasSearched() ? "no route here" : "finding route";
            }
            dc.drawText(cx, top + 4, h >= 120 && w >= 200 ? Graphics.FONT_LARGE : Graphics.FONT_SMALL, text, center);
            return;
        }

        var alongM = route.tracker.alongM();
        var numberFont = h < 120
            ? Graphics.FONT_LARGE
            : (w >= 200 ? Graphics.FONT_NUMBER_HOT : Graphics.FONT_NUMBER_MEDIUM);
        drawDistance(dc, Stops.formatM(Stops.reachM(stop, alongM)), cx, top, numberFont);
        top += dc.getFontHeight(numberFont);

        var bottom = y + h;
        var small = h >= 120 ? Graphics.FONT_SMALL : Graphics.FONT_XTINY;
        var lineH = dc.getFontHeight(small);
        var lines = h >= 120
            ? [stop[4], detour(stop), following(next[1], alongM)]
            : [detour(stop), stop[4]];
        for (var i = 0; i < lines.size() && top + lineH <= bottom; i++) {
            dc.drawText(cx, top, small, fit(dc, lines[i] as String, small, w - 8), center);
            top += lineH;
        }
    }

    //! Number fonts have no letters, so the unit is drawn separately.
    private function drawDistance(dc as Dc, text as String, cx as Number, y as Number, font as FontDefinition) as Void {
        var split = text.find(" ") as Number;
        var number = text.substring(0, split) as String;
        var unit = text.substring(split, text.length()) as String;
        var unitFont = Graphics.FONT_SMALL;
        var numberW = dc.getTextWidthInPixels(number, font);
        var left = cx - (numberW + dc.getTextWidthInPixels(unit, unitFont)) / 2;
        dc.drawText(left, y, font, number, Graphics.TEXT_JUSTIFY_LEFT);
        var baseline = y + Graphics.getFontAscent(font) - Graphics.getFontAscent(unitFont);
        dc.drawText(left + numberW, baseline, unitFont, unit, Graphics.TEXT_JUSTIFY_LEFT);
    }

    private function detour(stop as StopRow) as String {
        if (stop[1] < 40) {
            return "on route";
        }
        var side = stop[3] < 0 ? " left" : (stop[3] > 0 ? " right" : " off");
        return Stops.formatM(stop[1]) + side;
    }

    private function following(stop as StopRow?, alongM as Float) as String {
        return stop == null ? "last one" : "then " + Stops.formatM(Stops.reachM(stop, alongM));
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
