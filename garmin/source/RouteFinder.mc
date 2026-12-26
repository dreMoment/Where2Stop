import Toybox.Lang;
import Toybox.Math;

//! Picks the stored route that matches the course loaded on the device.
//!
//! Garmin does not share a course's line, only the distance left on it. So a route
//! matches when the rider is on it and it has the same distance left from there.
//! Without a course, or if nothing matches, the route under the rider is used.
class RouteFinder {
    //! Seconds a route must look wrong before the others are tried.
    private const MISFIT_S = 15;
    private const RESCAN_S = 30;
    private const RETRY_S = 10;
    //! About 1 km around a route, in degrees x1e5.
    private const MARGIN = 1000;
    private const NO_FIT = 100000.0;

    private var _library as RouteLibrary;
    private var _revision as Number;
    private var _route as LoadedRoute?;

    private var _misfitS as Number = 0;
    private var _sinceScanS as Number = 1000;
    private var _searched as Boolean = false;

    // Scan in progress: route being tried, or -1 when idle
    private var _scanAt as Number = -1;
    private var _best as Number = -1;
    private var _bestScore as Float = 0.0;
    private var _bestAlongM as Float = 0.0;

    public function initialize(library as RouteLibrary) {
        _library = library;
        _revision = library.revision;
    }

    public function route() as LoadedRoute? {
        return _route;
    }

    //! True once every route has been tried at least once.
    public function hasSearched() as Boolean {
        return _searched;
    }

    //! Call about once a second. `toGoM` is the distance left on the loaded course, if any.
    public function update(lat as Double, lon as Double, toGoM as Float?) as Void {
        if (_revision != _library.revision) {
            _revision = _library.revision;
            onRoutesChanged();
        }
        var count = _library.rows().size();
        if (count == 0) {
            return;
        }
        if (count == 1) {
            if (_route == null) {
                use(0, startGuess(0, toGoM));
            }
        } else if (_scanAt >= 0) {
            scanStep(lat, lon, toGoM);
        } else if (shouldScan(toGoM)) {
            _scanAt = 0;
            _best = -1;
        }
        var route = _route;
        if (route != null) {
            route.tracker.update(lat, lon);
        }
    }

    //! Keeps the current route if it is still there unchanged, and checks the others again.
    private function onRoutesChanged() as Void {
        _scanAt = -1;
        _searched = false;
        _sinceScanS = 1000;
        var route = _route;
        if (route == null) {
            return;
        }
        var rows = _library.rows();
        for (var i = 0; i < rows.size(); i++) {
            if (rows[i][0].equals(route.row[0]) && rows[i][1].equals(route.row[1])) {
                route.index = i;
                return;
            }
        }
        _route = null;
    }

    private function shouldScan(toGoM as Float?) as Boolean {
        _sinceScanS++;
        var route = _route;
        if (route == null) {
            return _sinceScanS >= RETRY_S;
        }
        var fine = !route.tracker.isOffRoute() && (toGoM == null || fits(route, toGoM));
        _misfitS = fine ? 0 : _misfitS + 1;
        return _misfitS >= MISFIT_S && _sinceScanS >= RESCAN_S;
    }

    //! Tries one route per call, so no single update takes long.
    private function scanStep(lat as Double, lon as Double, toGoM as Float?) as Void {
        var rows = _library.rows();
        while (_scanAt < rows.size() && !isNear(rows[_scanAt], lat, lon)) {
            _scanAt++;
        }
        if (_scanAt >= rows.size()) {
            finishScan();
            return;
        }
        var candidate = _library.load(_scanAt, startGuess(_scanAt, toGoM));
        if (candidate == null) {
            _scanAt++;
            return;
        }
        candidate.tracker.update(lat, lon);
        if (!candidate.tracker.isOffRoute()) {
            var fit = toGoM != null && fits(candidate, toGoM);
            var score = candidate.tracker.offM();
            // Routes sharing a road differ by a few metres of noise; keep the first of those.
            var lead = 30.0;
            if (fit) {
                score += mismatchM(candidate, toGoM as Float);
                lead = 0.0;
                // Good enough to show already. The rest of the scan may still find a better one.
                if (_route == null) {
                    _route = candidate;
                }
            } else {
                score += NO_FIT;
            }
            if (_best < 0 || score < _bestScore - lead) {
                _best = _scanAt;
                _bestScore = score;
                _bestAlongM = candidate.tracker.alongM();
            }
        }
        _scanAt++;
    }

    private function finishScan() as Void {
        _scanAt = -1;
        _sinceScanS = 0;
        _misfitS = 0;
        _searched = true;
        var route = _route;
        if (_best < 0 || (route != null && route.index == _best)) {
            return;
        }
        if (route == null || route.tracker.isOffRoute() || _bestScore < NO_FIT) {
            use(_best, _bestAlongM);
        }
    }

    private function use(i as Number, startM as Float) as Void {
        // Free the old route first, so two are never held while loading a third.
        _route = null;
        _route = _library.load(i, startM);
    }

    private function startGuess(i as Number, toGoM as Float?) as Float {
        var lengthM = _library.rows()[i][4];
        return toGoM == null || toGoM > lengthM ? 0.0 : lengthM - toGoM;
    }

    private function isNear(row as RouteRow, lat as Double, lon as Double) as Boolean {
        var y = lat * 100000;
        var x = lon * 100000;
        return y > row[5] - MARGIN && y < row[7] + MARGIN && x > row[6] - MARGIN && x < row[8] + MARGIN;
    }

    private function mismatchM(route as LoadedRoute, toGoM as Float) as Float {
        return (route.lengthM - route.tracker.alongM() - toGoM).abs();
    }

    //! Garmin and the app measure the same road slightly differently.
    private function fits(route as LoadedRoute, toGoM as Float) as Boolean {
        return mismatchM(route, toGoM) <= 500 + route.lengthM * 0.03;
    }
}
