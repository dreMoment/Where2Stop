import Toybox.Application.Storage;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;

//! Downloads the rider's routes through the phone, one small page at a time.
//! Only starts while the rider is looking at the field, to save battery and mobile data.
class RouteSync {
    private const RETRY_MS = 20000;
    private const REFRESH_MS = 600000;
    //! Tries every RETRY_MS before slowing down to REFRESH_MS. Waiting for the first routes
    //! takes about 10 minutes' worth, as the rider is probably setting this up right now.
    private const SETUP_TRIES = 30;
    private const TRIES = 3;
    //! Garmin draws the field about once a second, and only while its screen is open.
    private const SHOWN_MS = 5000;
    //! A reply can get lost when the phone goes out of range.
    private const TIMEOUT_MS = 60000;
    private const PARTIAL = "partial";
    private const LOADED = "loaded";

    private var _library as RouteLibrary;
    private var _busy as Boolean = false;
    private var _nextAt as Number;
    private var _queue as Array<RouteRow> = [] as Array<RouteRow>;
    private var _page as Number = 0;
    private var _total as Number = 0;
    //! Tells a late reply from the current one.
    private var _request as Number = 0;
    //! Key of the list being loaded, and of the last one fully loaded. The app shows the latter.
    private var _listKey as String = "";
    private var _loadedKey as String = "";
    private var _tries as Number = 0;
    private var _shownAt as Number?;
    private var _status as String = "connecting";

    public function initialize(library as RouteLibrary) {
        _library = library;
        var loaded = Storage.getValue(LOADED) as String?;
        if (loaded != null) {
            _loadedKey = loaded;
        }
        _nextAt = System.getTimer();
    }

    //! What to tell a rider who has no routes yet.
    public function status() as String {
        return _status;
    }

    //! Call whenever the field is drawn.
    public function shown() as Void {
        _shownAt = System.getTimer();
    }

    //! Call about once a second.
    public function tick() as Void {
        var now = System.getTimer();
        var shownAt = _shownAt;
        // Subtracting keeps this right when the timer wraps around.
        if (shownAt == null || now - shownAt > SHOWN_MS || now - _nextAt < 0) {
            return;
        }
        if (_busy) {
            _status = "phone not answering";
            retry();
            return;
        }
        requestList();
    }

    private function requestList() as Void {
        _queue = [] as Array<RouteRow>;
        request({ "k" => _loadedKey }, method(:onRows));
    }

    public function onRows(code as Number, data as Dictionary or String or Null, context as Object) as Void {
        if (!isCurrent(context)) {
            return;
        }
        if (code != 200 || !(data instanceof Dictionary) || !(data["r"] instanceof Array)) {
            fail(code);
            return;
        }
        var rows = data["r"] as Array<RouteRow>;
        // The server forgets old routes by itself. Keep them here until new ones arrive.
        if (rows.size() == 0) {
            _status = "send your routes";
            if (_library.rows().size() == 0) {
                retry();
            } else {
                _tries = 0;
                pause(REFRESH_MS);
            }
            return;
        }
        _listKey = data["k"] as String;
        dropPartial(rows);
        _library.arrange(rows);
        for (var i = 0; i < rows.size(); i++) {
            if (!_library.contains(rows[i])) {
                _queue.add(rows[i]);
            }
        }
        _total = _queue.size();
        _page = 0;
        nextPage();
    }

    public function onPage(code as Number, data as Dictionary or String or Null, context as Object) as Void {
        if (!isCurrent(context)) {
            return;
        }
        if (code != 200 || !(data instanceof Dictionary)) {
            fail(code);
            return;
        }
        _tries = 0;
        var row = _queue[0];
        _library.savePage(row, _page, data);
        _page++;
        if (_page >= row[3]) {
            _library.add(row);
            Storage.deleteValue(PARTIAL);
            _queue = _queue.slice(1, null);
            _page = 0;
        }
        nextPage();
    }

    private function nextPage() as Void {
        if (_queue.size() == 0) {
            _status = "up to date";
            _tries = 0;
            if (_loadedKey.equals(_listKey)) {
                pause(REFRESH_MS);
            } else {
                _loadedKey = _listKey;
                Storage.setValue(LOADED, _loadedKey);
                // Tells the server, so the app can show it.
                requestList();
            }
            return;
        }
        var row = _queue[0];
        if (_page == 0) {
            Storage.setValue(PARTIAL, row as Storage.ValueType);
        }
        _status = "loading " + (_total - _queue.size() + 1) + " of " + _total;
        request({ "r" => row[0], "v" => row[1], "p" => _page.toString() }, method(:onPage));
    }

    //! Removes what an interrupted download left behind, unless it is about to resume.
    private function dropPartial(rows as Array<RouteRow>) as Void {
        var partial = Storage.getValue(PARTIAL) as RouteRow?;
        if (partial == null || _library.contains(partial)) {
            return;
        }
        for (var i = 0; i < rows.size(); i++) {
            if (rows[i][0].equals(partial[0]) && rows[i][1].equals(partial[1])) {
                return;
            }
        }
        _library.deletePages(partial);
        Storage.deleteValue(PARTIAL);
    }

    private function request(params as Dictionary, callback as Method(code as Number, data as Dictionary or String or Null, context as Object) as Void) as Void {
        _request++;
        _busy = true;
        _nextAt = System.getTimer() + TIMEOUT_MS;
        Communications.makeWebRequest(Config.API, params as Dictionary<Object, Object>, {
            :method => Communications.HTTP_REQUEST_METHOD_GET,
            :headers => { "X-Pair-Code" => _library.pairCode() },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON,
            :context => _request
        }, callback);
    }

    private function isCurrent(context as Object) as Boolean {
        return context.equals(_request);
    }

    private function fail(code as Number) as Void {
        _status = code == Communications.BLE_CONNECTION_UNAVAILABLE ? "connect your phone" : "sync error " + code;
        retry();
    }

    //! Tries again soon at first, then rarely: the phone may be out of signal for the whole ride.
    private function retry() as Void {
        _tries++;
        var quick = _library.rows().size() == 0 ? SETUP_TRIES : TRIES;
        pause(_tries < quick ? RETRY_MS : REFRESH_MS);
    }

    private function pause(ms as Number) as Void {
        _busy = false;
        _nextAt = System.getTimer() + ms;
    }
}
