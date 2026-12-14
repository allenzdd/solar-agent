package online.fssolarhw.agent;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.ValueCallback;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

final class OfflineVoice {
    static final int SAMPLE_RATE = 16000;
    private static final int CHANNELS = AudioFormat.CHANNEL_IN_MONO;
    private static final int FORMAT = AudioFormat.ENCODING_PCM_16BIT;
    private static final String MODEL_NAME = "vosk-model-small-cn-0.22";
    private static final String TAG = "SolarOfflineVoice";

    private final Activity activity;
    private final ValueCallback<String> resultCallback;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Session current;
    private Model model;

    OfflineVoice(Activity activity, ValueCallback<String> resultCallback) {
        this.activity = activity;
        this.resultCallback = resultCallback;
    }

    void open(boolean lightTheme) {
        if (current != null) return;
        int theme = lightTheme ? android.R.style.Theme_Material_Light_Dialog_Alert
                : android.R.style.Theme_Material_Dialog_Alert;
        AlertDialog dialog = new AlertDialog.Builder(activity, theme)
                .setTitle(R.string.voice_title)
                .setMessage(R.string.voice_preparing)
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(R.string.voice_finish, null)
                .create();
        Session session = new Session(dialog);
        current = session;
        dialog.setOnDismissListener(ignored -> {
            if (current == session) {
                current = null;
                session.cancelled = true;
            }
        });
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(ignored -> {
            session.finished = true;
            dialog.setMessage(activity.getString(R.string.voice_processing));
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
        });
        worker.execute(() -> recognize(session));
    }

    void cancel() {
        if (current != null) {
            Session pending = current;
            current = null;
            pending.cancelled = true;
            pending.dialog.dismiss();
        }
    }

    void close() {
        cancel();
        worker.execute(() -> {
            if (model != null) model.close();
        });
        worker.shutdown();
    }

    private void recognize(Session session) {
        String result = "";
        int message = R.string.voice_no_words;
        try {
            if (model == null) model = new Model(prepareModel(activity).getAbsolutePath());
            if (session.cancelled) return;
            result = record(session);
        } catch (IOException | JSONException | RuntimeException | LinkageError error) {
            Log.w(TAG, "Unable to complete local voice recognition", error);
            message = R.string.voice_error;
        }
        String transcript = result;
        int errorMessage = message;
        activity.runOnUiThread(() -> {
            if (current != session) return;
            current = null;
            session.dialog.dismiss();
            if (transcript.isEmpty()) {
                Toast.makeText(activity, errorMessage, Toast.LENGTH_SHORT).show();
            } else {
                resultCallback.onReceiveValue(transcript);
            }
        });
    }

    private String record(Session session) throws IOException, JSONException {
        int minimum = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNELS, FORMAT);
        if (minimum < 0) throw new IOException("Unsupported microphone format");
        AudioRecord microphone = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,
                SAMPLE_RATE, CHANNELS, FORMAT, Math.max(minimum, 6400));
        try (Recognizer recognizer = new Recognizer(model, SAMPLE_RATE)) {
            if (session.cancelled) return "";
            microphone.startRecording();
            if (microphone.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                throw new IOException("Microphone did not start");
            }
            activity.runOnUiThread(() -> {
                if (current == session) {
                    session.dialog.setMessage(activity.getString(R.string.voice_recording));
                    session.dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(true);
                }
            });
            long deadline = SystemClock.elapsedRealtime() + 30_000;
            short[] samples = new short[1600];
            StringBuilder transcript = new StringBuilder();
            while (!session.finished && !session.cancelled && SystemClock.elapsedRealtime() < deadline) {
                int count = microphone.read(samples, 0, samples.length);
                if (count < 0) throw new IOException("Microphone read failed: " + count);
                if (count == 0) break;
                if (recognizer.acceptWaveForm(samples, count)) {
                    appendResult(transcript, recognizer.getResult());
                }
            }
            if (session.cancelled) return "";
            appendResult(transcript, recognizer.getFinalResult());
            return formatTranscript(transcript.toString());
        } finally {
            microphone.release();
        }
    }

    static void appendResult(StringBuilder transcript, String json) throws JSONException {
        String text = new JSONObject(json).optString("text").trim();
        if (!text.isEmpty()) {
            if (transcript.length() > 0) transcript.append(' ');
            transcript.append(text);
        }
    }

    static String formatTranscript(String text) {
        return text.trim().replaceAll("(?<=[\\u3400-\\u9FFF])\\s+(?=[\\u3400-\\u9FFF])", "");
    }

    static synchronized File prepareModel(Context context) throws IOException {
        File base = context.getNoBackupFilesDir();
        File modelDirectory = new File(base, MODEL_NAME);
        File ready = new File(modelDirectory, ".ready");
        if (ready.isFile()) return modelDirectory;
        String allowed = modelDirectory.getCanonicalPath() + File.separator;
        try (ZipInputStream modelZip = new ZipInputStream(context.getAssets().open("voice-model.zip"))) {
            byte[] buffer = new byte[65536];
            for (ZipEntry entry; (entry = modelZip.getNextEntry()) != null; ) {
                if (entry.isDirectory()) continue;
                File file = new File(base, entry.getName()).getCanonicalFile();
                if (!file.getPath().startsWith(allowed)) throw new IOException("Unexpected model file");
                File directory = file.getParentFile();
                if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Create model directory");
                try (FileOutputStream output = new FileOutputStream(file)) {
                    for (int count; (count = modelZip.read(buffer)) != -1; ) output.write(buffer, 0, count);
                }
            }
        }
        if (!new File(modelDirectory, "am/final.mdl").isFile() || !ready.createNewFile()) {
            throw new IOException("Incomplete voice model");
        }
        return modelDirectory;
    }

    private static final class Session {
        final AlertDialog dialog;
        volatile boolean finished;
        volatile boolean cancelled;

        Session(AlertDialog dialog) {
            this.dialog = dialog;
        }
    }
}
