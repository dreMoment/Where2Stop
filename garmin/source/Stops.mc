import Toybox.Lang;

//! [metres along route, detour metres, type (0 water, 1 grocery), side (-1 left, 1 right), name]
typedef StopRow as [Number, Number, Number, Number, String];

module Stops {
    const WATER = 0;
    const GROCERY = 1;

    //! Metres to ride to a stop, detour included.
    function reachM(stop as StopRow, alongM as Float) as Float {
        var ahead = stop[0] - alongM;
        return (ahead < 0 ? 0.0 : ahead) + stop[1];
    }

    //! The two closest stops of a type still ahead, counting the detour.
    function nextTwo(stops as Array<StopRow>, type as Number, alongM as Float) as [StopRow?, StopRow?] {
        var first = null as StopRow?;
        var second = null as StopRow?;
        for (var i = 0; i < stops.size(); i++) {
            var stop = stops[i];
            // Same 50 m grace as the phone app before a stop counts as passed.
            if (stop[2] != type || stop[0] + 50 < alongM) {
                continue;
            }
            var reach = reachM(stop, alongM);
            // Stops are in route order, so nothing further on can be closer.
            if (second != null && stop[0] - alongM > reachM(second, alongM)) {
                break;
            }
            if (first == null || reach < reachM(first, alongM)) {
                second = first;
                first = stop;
            } else if (second == null || reach < reachM(second, alongM)) {
                second = stop;
            }
        }
        return [first, second];
    }

    //! Closer than this, a stop counts as being on the route.
    const ON_ROUTE_M = 40;

    //! Which way to turn off for a stop: -1 left, 1 right, 0 when it is on the route.
    function arrow(stop as StopRow) as Number {
        return stop[1] < ON_ROUTE_M ? 0 : stop[3];
    }

    function detour(stop as StopRow, spelledOut as Boolean) as String {
        if (stop[1] < ON_ROUTE_M) {
            return "On route";
        }
        return formatM(stop[1]) + (spelledOut ? " off route" : " off");
    }

    //! The app marks water that OpenStreetMap does not confirm as drinkable with a "?".
    function shownName(stop as StopRow) as String {
        var name = stop[4];
        return stop[2] == WATER && name.find("?") != null ? "Unconfirmed" : name;
    }

    function formatM(m as Numeric) as String {
        if (m < 995) {
            return ((m / 10.0 + 0.5).toNumber() * 10).toString() + " m";
        }
        var km = m / 1000.0;
        return km.format(km < 99.95 ? "%.1f" : "%.0f") + " km";
    }
}
