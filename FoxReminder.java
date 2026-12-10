package de.foxpdf.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.Calendar;

// Erinnert einmal im Monat an neue Belege (Quittungen fotografieren)
public class FoxReminder extends BroadcastReceiver {
    public static final String PREF = "foxpdf_remind";
    private static final String ACT = "de.foxpdf.REMIND";
    private static final String[] MON = {"Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"};

    @Override
    public void onReceive(Context c, Intent i) {
        String a = i.getAction();
        if (ACT.equals(a)) {
            show(c);
        }
        schedule(c);
    }

    private static PendingIntent pi(Context c) {
        Intent i = new Intent(c, FoxReminder.class).setAction(ACT);
        return PendingIntent.getBroadcast(c, 7311, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    public static void schedule(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) {
            return;
        }
        PendingIntent pi = pi(c);
        if (!p.getBoolean("on", false)) {
            am.cancel(pi);
            return;
        }
        int day = p.getInt("day", 1);
        Calendar now = Calendar.getInstance();
        Calendar t = Calendar.getInstance();
        t.set(Calendar.DAY_OF_MONTH, day);
        t.set(Calendar.HOUR_OF_DAY, 18);
        t.set(Calendar.MINUTE, 0);
        t.set(Calendar.SECOND, 0);
        t.set(Calendar.MILLISECOND, 0);
        if (!t.after(now)) {
            t.add(Calendar.MONTH, 1);
        }
        am.set(AlarmManager.RTC_WAKEUP, t.getTimeInMillis(), pi);
    }

    public static void show(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(c, "android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return;
        }
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            return;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("belege", "Belege-Erinnerung", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Calendar last = Calendar.getInstance();
        last.add(Calendar.MONTH, -1);
        Intent open = new Intent(c, MainActivity.class).setAction("de.foxpdf.SHORTCUT").setData(Uri.parse("foxpdf://beleg"));
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, 7312, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, "belege")
                .setSmallIcon(c.getResources().getIdentifier("fox_notify", "drawable", c.getPackageName()))
                .setContentTitle("Neue Quittungen?")
                .setContentText("Fotografiere die Belege aus " + MON[last.get(Calendar.MONTH)] + " – dann fehlt am Jahresende nichts.")
                .setStyle(new NotificationCompat.BigTextStyle().bigText("Fotografiere die Belege aus " + MON[last.get(Calendar.MONTH)] + " – Kassenzettel, Handwerker, Spenden, Arzt. Dann fehlt am Jahresende nichts."))
                .setColor(0xFFE8640C)
                .setAutoCancel(true)
                .setContentIntent(pi);
        nm.notify(7311, b.build());
    }
}
