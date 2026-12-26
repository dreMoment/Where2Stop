import Toybox.Application;
import Toybox.Application.Storage;
import Toybox.Cryptography;
import Toybox.Lang;

//! [id, version, name, pages, length in metres, min lat, min lon, max lat, max lon], degrees x1e5
typedef RouteRow as [String, String, String, Number, Number, Number, Number, Number, Number];

class LoadedRoute {
    public var row as RouteRow;
    public var index as Number;
    public var name as String;
    public var lengthM as Number;
    public var stops as Array<StopRow>;
    public var tracker as RouteTracker;

    public function initialize(i as Number, routeRow as RouteRow, track as Array<Number>,
                               routeStops as Array<StopRow>, startM as Float) {
        row = routeRow;
        index = i;
        name = routeRow[2];
        lengthM = routeRow[4];
        stops = routeStops;
        tracker = new RouteTracker(track, startM);
    }
}

//! The routes kept on the device, so a ride needs no phone.
class RouteLibrary {
    private const ROWS = "rows";
    private const CODE = "code";
    //! Without I, L, O and U, which are easy to misread.
    private const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

    protected var _rows as Array<RouteRow> = [] as Array<RouteRow>;
    //! Goes up when routes are replaced, moved or removed, but not when one is added at the end:
    //! a search under way simply reaches the new one, instead of starting over for each download.
    public var revision as Number = 0;

    public function initialize() {
        var rows = Storage.getValue(ROWS);
        if (rows != null) {
            _rows = rows as Array<RouteRow>;
        }
    }

    public function rows() as Array<RouteRow> {
        return _rows;
    }

    public function load(i as Number, startM as Float) as LoadedRoute? {
        var row = _rows[i];
        var track = [] as Array<Number>;
        var stops = [] as Array<StopRow>;
        for (var p = 0; p < row[3]; p++) {
            var page = Storage.getValue(pageKey(row, p)) as Dictionary?;
            if (page == null) {
                return null;
            }
            if (page["t"] != null) {
                track.addAll(page["t"] as Array<Number>);
            } else {
                stops.addAll(page["s"] as Array<StopRow>);
            }
        }
        return track.size() < 6 ? null : new LoadedRoute(i, row, track, stops, startM);
    }

    public function savePage(row as RouteRow, page as Number, data as Dictionary) as Void {
        Storage.setValue(pageKey(row, page), data as Storage.ValueType);
    }

    //! Makes a fully downloaded route usable, in place of its older version.
    public function add(row as RouteRow) as Void {
        var kept = [] as Array<RouteRow>;
        for (var i = 0; i < _rows.size(); i++) {
            if (_rows[i][0].equals(row[0])) {
                deletePages(_rows[i]);
            } else {
                kept.add(_rows[i]);
            }
        }
        if (kept.size() < _rows.size()) {
            revision++;
        }
        kept.add(row);
        saveRows(kept);
    }

    //! Puts the routes in the server's order and drops the ones it no longer has.
    public function arrange(wanted as Array<RouteRow>) as Void {
        var kept = [] as Array<RouteRow>;
        for (var w = 0; w < wanted.size(); w++) {
            var i = find(_rows, wanted[w][0]);
            if (i >= 0) {
                kept.add(_rows[i]);
            }
        }
        var same = kept.size() == _rows.size();
        for (var i = 0; i < _rows.size(); i++) {
            if (find(kept, _rows[i][0]) < 0) {
                deletePages(_rows[i]);
            }
            same = same && kept[i][0].equals(_rows[i][0]);
        }
        if (!same) {
            revision++;
            saveRows(kept);
        }
    }

    public function contains(row as RouteRow) as Boolean {
        var i = find(_rows, row[0]);
        return i >= 0 && _rows[i][1].equals(row[1]);
    }

    public function deletePages(row as RouteRow) as Void {
        for (var p = 0; p < row[3]; p++) {
            Storage.deleteValue(pageKey(row, p));
        }
    }

    //! The code that links this device to the phone app. Made once, then kept.
    public function pairCode() as String {
        var code = Storage.getValue(CODE) as String?;
        if (code == null) {
            var bytes = Cryptography.randomBytes(10);
            code = "";
            for (var i = 0; i < bytes.size(); i++) {
                var at = bytes[i] & 31;
                code += LETTERS.substring(at, at + 1);
            }
            Storage.setValue(CODE, code);
        }
        return code;
    }

    private function saveRows(rows as Array<RouteRow>) as Void {
        _rows = rows;
        Storage.setValue(ROWS, rows as Storage.ValueType);
    }

    private function find(rows as Array<RouteRow>, id as String) as Number {
        for (var i = 0; i < rows.size(); i++) {
            if (rows[i][0].equals(id)) {
                return i;
            }
        }
        return -1;
    }

    private function pageKey(row as RouteRow, page as Number) as String {
        return row[0] + "." + row[1] + "." + page;
    }
}
