package app.tinkerbell.pocketspark;

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** WG1: a capture action, never an on/off switch or a source of task data. */
public class NewTaskTileService extends TileService {
    @Override
    public void onStartListening() {
        super.onStartListening();
        Tile tile = getQsTile();
        if (tile != null) {
            tile.setState(Tile.STATE_INACTIVE);
            tile.updateTile();
        }
    }

    @Override
    public void onClick() {
        super.onClick();
        // Pocket may show private tasks: let Android unlock before bringing it forward.
        if (isLocked()) unlockAndRun(this::openCapture);
        else openCapture();
    }

    @SuppressWarnings("deprecation") // The Intent overload is required on Android 7–13.
    private void openCapture() {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("tinkerbell-pocket://new"), this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            PendingIntent launch = PendingIntent.getActivity(this, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            startActivityAndCollapse(launch);
        } else {
            startActivityAndCollapse(intent);
        }
    }
}
