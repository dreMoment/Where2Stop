import Toybox.Lang;
import Toybox.Math;

//! Finds how far along the route the rider is.
//! The track is flat: lat x1e5, lon x1e5, metres along route.
class RouteTracker {
    //! Beyond this the rider counts as off the route, as in the phone app.
    public static const OFF_ROUTE_M = 250;

    private const LOOK_BACK_M = 500;
    private const LOOK_AHEAD_M = 1500;
    private const M_PER_UNIT = 1.11195;

    private var _t as Array<Number>;
    private var _segments as Number;
    private var _seg as Number = 0;

    private var _alongM as Float = 0.0;
    private var _offM as Float = 0.0;
    private var _located as Boolean = false;

    // Best match of the current search
    private var _bestCost as Float = 0.0;
    private var _bestSeg as Number = -1;
    private var _bestAlong as Float = 0.0;
    private var _bestOff as Float = 0.0;

    //! `startM` is the first guess, which settles places the route passes twice.
    public function initialize(track as Array<Number>, startM as Float) {
        _t = track;
        _alongM = startM;
        _segments = track.size() / 3 - 1;
    }

    public function isOffRoute() as Boolean {
        return _offM > OFF_ROUTE_M;
    }

    public function offM() as Float {
        return _offM;
    }

    public function alongM() as Float {
        return _alongM;
    }

    public function update(latDeg as Double, lonDeg as Double) as Void {
        var lat = Math.round(latDeg * 100000).toNumber();
        var lon = Math.round(lonDeg * 100000).toNumber();
        var lonScale = (M_PER_UNIT * Math.cos(Math.toRadians(latDeg))).toFloat();

        if (_located && searchNearby(lat, lon, lonScale)) {
            return;
        }
        _bestSeg = -1;
        for (var i = 0; i < _segments; i++) {
            // Where the route passes the same place twice, prefer the pass closest to
            // the last known position. The cap keeps shortcuts from being ignored.
            tryMatch(i, lat, lon, lonScale, 0.002, 40.0);
        }
        accept();
    }

    private function searchNearby(lat as Number, lon as Number, lonScale as Float) as Boolean {
        var first = _seg;
        while (first > 0 && _t[first * 3 + 2] > _alongM - LOOK_BACK_M) {
            first--;
        }
        _bestSeg = -1;
        for (var i = first; i < _segments && _t[i * 3 + 2] < _alongM + LOOK_AHEAD_M; i++) {
            // Stops the position jumping to the way back near a turnaround.
            tryMatch(i, lat, lon, lonScale, 0.05, 1000.0);
        }
        if (_bestSeg < 0 || _bestOff > OFF_ROUTE_M) {
            return false;
        }
        accept();
        return true;
    }

    private function tryMatch(i as Number, lat as Number, lon as Number, lonScale as Float,
                              jumpWeight as Float, jumpMax as Float) as Void {
        var a = i * 3;
        var ax = (_t[a + 1] - lon) * lonScale;
        var ay = (_t[a] - lat) * M_PER_UNIT;
        var ex = (_t[a + 4] - _t[a + 1]) * lonScale;
        var ey = (_t[a + 3] - _t[a]) * M_PER_UNIT;
        var len2 = ex * ex + ey * ey;
        var f = 0.0;
        if (len2 > 0) {
            f = -(ax * ex + ay * ey) / len2;
            if (f < 0) {
                f = 0.0;
            } else if (f > 1) {
                f = 1.0;
            }
        }
        var px = ax + f * ex;
        var py = ay + f * ey;
        var off = Math.sqrt(px * px + py * py).toFloat();
        var along = (_t[a + 2] + f * (_t[a + 5] - _t[a + 2])).toFloat();
        var jump = (along - _alongM).abs() * jumpWeight;
        var cost = off + (jump > jumpMax ? jumpMax : jump);
        if (_bestSeg < 0 || cost < _bestCost) {
            _bestCost = cost;
            _bestSeg = i;
            _bestAlong = along;
            _bestOff = off;
        }
    }

    private function accept() as Void {
        _seg = _bestSeg;
        _alongM = _bestAlong;
        _offM = _bestOff;
        _located = true;
    }
}
