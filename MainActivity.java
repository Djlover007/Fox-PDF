package de.foxpdf.app;

import android.os.Bundle;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PdfPlugin.class);
        registerPlugin(UpdatePlugin.class);
        super.onCreate(savedInstanceState);
        // Zurueck-Taste: zuerst fragt die Oberflaeche (Blatt schliessen, Editor verlassen),
        // erst wenn dort nichts mehr offen ist, geht die App in den Hintergrund.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null || getBridge().getWebView() == null) {
                    finish();
                    return;
                }
                getBridge().getWebView().evaluateJavascript(
                        "(window.foxBack&&window.foxBack())?'1':'0'",
                        v -> {
                            if (!"\"1\"".equals(v)) {
                                moveTaskToBack(true);
                            }
                        });
            }
        });
    }
}
