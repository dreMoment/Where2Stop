import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

class Where2StopApp extends Application.AppBase {
    public function initialize() {
        AppBase.initialize();
    }

    public function getInitialView() as [Views] or [Views, InputDelegates] {
        var library = new RouteLibrary();
        return [new StopField(library, new RouteFinder(library), new RouteSync(library))];
    }
}
