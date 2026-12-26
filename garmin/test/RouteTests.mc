import Toybox.Lang;
import Toybox.Test;

//! North 2.2 km and back on the same road, along lon 8.0.
(:test)
function outAndBackKeepsDirection(logger as Logger) as Boolean {
    var tracker = new RouteTracker([4700000, 800000, 0, 4702000, 800000, 2224, 4700000, 800000, 4448] as Array<Number>, 0.0);
    for (var i = 0; i <= 20; i++) {
        tracker.update(47.0d + i * 0.001d, 8.0d);
    }
    logger.debug("turn " + tracker.alongM());
    Test.assert((tracker.alongM() - 2224).abs() < 5);
    for (var i = 19; i >= 5; i--) {
        tracker.update(47.0d + i * 0.001d, 8.0d);
    }
    logger.debug("way back " + tracker.alongM());
    return (tracker.alongM() - 3892).abs() < 5 && !tracker.isOffRoute();
}

(:test)
function flagsOffRouteAndRecovers(logger as Logger) as Boolean {
    var tracker = new RouteTracker([4700000, 800000, 0, 4710000, 800000, 11120] as Array<Number>, 0.0);
    tracker.update(47.01d, 8.0d);
    Test.assert(!tracker.isOffRoute());
    tracker.update(47.02d, 8.01d);
    Test.assert(tracker.isOffRoute());
    tracker.update(47.05d, 8.0d);
    logger.debug("rejoined " + tracker.alongM());
    return !tracker.isOffRoute() && (tracker.alongM() - 5560).abs() < 5;
}

(:test)
function ranksByReachAndSkipsPassed(logger as Logger) as Boolean {
    var stops = [
        [6000, 20, 0, 0, "Old"],
        [20300, 1500, 0, 1, "Up the hill"],
        [20500, 10, 1, 0, "Shop"],
        [20900, 100, 0, -1, "By the road"],
        [30000, 0, 0, 0, "Later"]
    ] as Array<StopRow>;
    var next = Stops.nextTwo(stops, Stops.WATER, 20000.0, 0, 333.0);
    Test.assertEqual((next[0] as StopRow)[4], "By the road");
    Test.assertEqual((next[1] as StopRow)[4], "Up the hill");
    return Stops.nextTwo(stops, Stops.WATER, 31000.0, 0, 333.0)[0] == null;
}

//! Volg is open Monday 08:00-18:30.
(:test)
function skipsShopsClosedOnArrival(logger as Logger) as Boolean {
    var monday = [(2 << 23) | (480 << 12) | 630] as Array<Number>;
    var saturdayNight = [(64 << 23) | (1200 << 12) | 420] as Array<Number>;
    var stops = [
        [10000, 0, 1, 0, "Volg", monday],
        [20000, 0, 1, 0, "No hours"],
        [30000, 0, 1, 0, "Bar", saturdayNight],
        [40000, 0, 1, 0, "Never", [] as Array<Number>]
    ] as Array<StopRow>;
    // 10 km at 20 km/h take 30 minutes: 17:50 is early enough, 18:05 is not.
    var next = Stops.nextTwo(stops, Stops.GROCERY, 0.0, 1440 + 17 * 60 + 50, 333.0);
    Test.assertEqual((next[0] as StopRow)[4], "Volg");
    Test.assertEqual((next[1] as StopRow)[4], "No hours");
    next = Stops.nextTwo(stops, Stops.GROCERY, 0.0, 1440 + 18 * 60 + 5, 333.0);
    Test.assertEqual((next[0] as StopRow)[4], "No hours");
    Test.assert(next[1] == null);
    Test.assert(!Stops.hoursKnown(stops[1]) && Stops.hoursKnown(stops[0]) && Stops.hoursKnown(stops[3]));
    // Not open yet now, but open on arrival.
    next = Stops.nextTwo(stops, Stops.GROCERY, 0.0, 1440 + 7 * 60 + 45, 333.0);
    Test.assertEqual((next[0] as StopRow)[4], "Volg");
    // All closed: the closest one, alone.
    next = Stops.nextTwo(stops, Stops.GROCERY, 25000.0, 3 * 1440, 333.0);
    Test.assertEqual((next[0] as StopRow)[4], "Bar");
    Test.assert(next[1] == null);
    // Open past Saturday midnight, which is where the week wraps around.
    Test.assert(Stops.openAt(stops[2], 6 * 1440 + 1300));
    Test.assert(Stops.openAt(stops[2], 170));
    return !Stops.openAt(stops[2], 185);
}

(:test)
function formatsDistances(logger as Logger) as Boolean {
    Test.assertEqual(Stops.formatM(304), "300 m");
    Test.assertEqual(Stops.formatM(4249), "4.2 km");
    Test.assertEqual(Stops.formatM(120400), "120 km");
    return true;
}

//! A: 11.1 km north. B: the same first half, then 7.6 km east. C: A ridden south.
(:debug)
class FakeLibrary extends RouteLibrary {
    private var _tracks as Array<Array<Number> > = [
        [4700000, 800000, 0, 4710000, 800000, 11120],
        [4700000, 800000, 0, 4705000, 800000, 5560, 4705000, 810000, 13140],
        [4710000, 800000, 0, 4700000, 800000, 11120]
    ] as Array<Array<Number> >;

    public function initialize() {
        RouteLibrary.initialize();
        _rows = [
            ["a", "1", "A", 1, 11120, 4700000, 800000, 4710000, 800000],
            ["b", "1", "B", 1, 13140, 4700000, 800000, 4705000, 810000],
            ["c", "1", "C", 1, 11120, 4700000, 800000, 4710000, 800000]
        ] as Array<RouteRow>;
    }

    public function load(i as Number, startM as Float) as LoadedRoute? {
        return new LoadedRoute(i, _rows[i], _tracks[i], [] as Array<StopRow>, startM);
    }

    //! Adds a copy of the first route, as a download in progress does.
    public function addCopy() as Void {
        var row = _rows[0].slice(0, null) as RouteRow;
        row[0] = "copy" + _rows.size();
        _tracks.add(_tracks[0]);
        add(row);
    }

    public function dropFirst() as Void {
        _rows = _rows.slice(1, null) as Array<RouteRow>;
        _tracks = _tracks.slice(1, null) as Array<Array<Number> >;
        revision++;
    }
}

//! Stays at a place for a while and returns the name of the route in use.
(:debug)
function settle(finder as RouteFinder, lat as Double, lon as Double, toGoM as Float?) as String {
    for (var i = 0; i < 60; i++) {
        finder.update(lat, lon, toGoM);
    }
    var route = finder.route();
    return route == null ? "none" : route.name;
}

(:test)
function describesStops(logger as Logger) as Boolean {
    var fountain = [100, 70, 0, -1, "Fountain?"] as StopRow;
    Test.assertEqual(Stops.shownName(fountain), "Unconfirmed");
    Test.assertEqual(Stops.detour(fountain, true), "70 m off route");
    Test.assertEqual(Stops.arrow(fountain), -1);
    var shop = [100, 20, 1, 1, "Volg"] as StopRow;
    Test.assertEqual(Stops.shownName(shop), "Volg");
    Test.assertEqual(Stops.detour(shop, false), "On route");
    Test.assertEqual(Stops.arrow(shop), 0);
    return true;
}

(:test)
function picksLoadedCourseOnSharedRoad(logger as Logger) as Boolean {
    // 1.1 km in: 10 km left on A, 12 km on B, 1.1 km on C. Garmin measures 1% longer.
    Test.assertEqual(settle(new RouteFinder(new FakeLibrary()), 47.01d, 8.0d, 10110.0), "A");
    Test.assertEqual(settle(new RouteFinder(new FakeLibrary()), 47.01d, 8.0d, 12150.0), "B");
    Test.assertEqual(settle(new RouteFinder(new FakeLibrary()), 47.01d, 8.0d, 1120.0), "C");
    return true;
}

(:test)
function switchesWhenAnotherCourseIsLoaded(logger as Logger) as Boolean {
    var finder = new RouteFinder(new FakeLibrary());
    Test.assertEqual(settle(finder, 47.01d, 8.0d, 10000.0), "A");
    Test.assertEqual(settle(finder, 47.01d, 8.0d, 12030.0), "B");
    return true;
}

(:test)
function followsTheRoadWithoutCourse(logger as Logger) as Boolean {
    var finder = new RouteFinder(new FakeLibrary());
    Test.assertEqual(settle(finder, 47.01d, 8.0d, null), "A");
    Test.assertEqual(settle(finder, 47.05d, 8.05d, null), "B");
    return true;
}

(:test)
function toleratesUselessDistance(logger as Logger) as Boolean {
    var finder = new RouteFinder(new FakeLibrary());
    // Fits none of the routes, so the first one under the rider is kept.
    Test.assertEqual(settle(finder, 47.01d, 8.0d, 5000.0), "A");
    Test.assertEqual(settle(finder, 47.02d, 8.0d, 5000.0), "A");
    return true;
}

(:test)
function findsNothingFarAwayThenRecovers(logger as Logger) as Boolean {
    var finder = new RouteFinder(new FakeLibrary());
    Test.assertEqual(settle(finder, 46.0d, 8.0d, 10000.0), "none");
    Test.assert(finder.hasSearched());
    Test.assertEqual(settle(finder, 47.01d, 8.0d, 10000.0), "A");
    return true;
}

(:test)
function followsChangesToTheRoutes(logger as Logger) as Boolean {
    var library = new FakeLibrary();
    var finder = new RouteFinder(library);
    Test.assertEqual(settle(finder, 47.01d, 8.0d, 12030.0), "B");
    library.dropFirst();
    Test.assertEqual(settle(finder, 47.01d, 8.0d, 12030.0), "B");
    library.dropFirst();
    Test.assertEqual(settle(finder, 47.01d, 8.0d, null), "C");
    return true;
}

(:test)
function findsRouteWhileOthersDownload(logger as Logger) as Boolean {
    var library = new FakeLibrary();
    var finder = new RouteFinder(library);
    var name = "none";
    for (var i = 0; i < 20 && name.equals("none"); i++) {
        // One finished download every 3 seconds, which is faster than the search
        library.addCopy();
        for (var s = 0; s < 3; s++) {
            finder.update(47.01d, 8.0d, 12030.0);
        }
        var route = finder.route();
        name = route == null ? "none" : route.name;
    }
    library.arrange([] as Array<RouteRow>);
    Test.assertEqual(name, "B");
    return true;
}

(:test)
function storesReplacesAndDropsRoutes(logger as Logger) as Boolean {
    var library = new RouteLibrary();
    library.arrange([] as Array<RouteRow>);
    var x1 = ["x", "1", "X", 2, 11120, 4700000, 800000, 4710000, 800000] as RouteRow;
    var x2 = ["x", "2", "X new", 2, 11120, 4700000, 800000, 4710000, 800000] as RouteRow;
    library.savePage(x1, 0, { "t" => [4700000, 800000, 0, 4710000, 800000, 11120] });
    library.savePage(x1, 1, { "s" => [[100, 5, 0, 1, "Tap"]] });
    library.add(x1);
    // A fresh one reads what the first one wrote, as after a restart.
    var again = new RouteLibrary();
    var route = again.load(0, 0.0) as LoadedRoute;
    Test.assertEqual(route.stops[0][4], "Tap");
    Test.assert(again.contains(x1) && !again.contains(x2));
    again.savePage(x2, 0, { "t" => [4700000, 800000, 0, 4710000, 800000, 11120] });
    again.savePage(x2, 1, { "s" => [[100, 5, 0, 1, "Shop"]] });
    again.add(x2);
    Test.assertEqual(again.rows().size(), 1);
    Test.assertEqual((again.load(0, 0.0) as LoadedRoute).name, "X new");
    again.arrange([] as Array<RouteRow>);
    Test.assertEqual(new RouteLibrary().rows().size(), 0);
    return true;
}

(:test)
function keepsItsPairCode(logger as Logger) as Boolean {
    var code = new RouteLibrary().pairCode();
    logger.debug(code);
    Test.assertEqual(code.length(), 10);
    return new RouteLibrary().pairCode().equals(code);
}
