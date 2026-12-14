package online.fssolarhw.agent;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.UUID;

public final class CameraPhotos extends ContentProvider {
    static final String AUTHORITY = "online.fssolarhw.agent.camera";
    private static final long MAX_AGE_MS = 24 * 60 * 60 * 1000L;

    static Uri prepare(Context context) throws IOException {
        File directory = new File(context.getCacheDir(), "camera");
        if (!directory.isDirectory() && !directory.mkdirs()) {
            throw new IOException("Camera cache unavailable");
        }
        File[] oldPhotos = directory.listFiles();
        if (oldPhotos != null) {
            long expiration = System.currentTimeMillis() - MAX_AGE_MS;
            for (File photo : oldPhotos) {
                if (photo.lastModified() < expiration) photo.delete();
            }
        }
        File photo = new File(directory, UUID.randomUUID() + ".jpg");
        if (!photo.createNewFile()) throw new IOException("Camera photo already exists");
        return new Uri.Builder().scheme("content").authority(AUTHORITY)
                .appendPath(photo.getName()).build();
    }

    static File getPhoto(Context context, Uri uri) {
        if (!AUTHORITY.equals(uri.getAuthority()) || uri.getPathSegments().size() != 1) {
            throw new IllegalArgumentException("Invalid photo URI");
        }
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("[0-9a-f-]{36}\\.jpg")) {
            throw new IllegalArgumentException("Invalid photo name");
        }
        return new File(new File(context.getCacheDir(), "camera"), name);
    }

    @Override public boolean onCreate() { return true; }

    @Override public String getType(Uri uri) { return "image/jpeg"; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File photo = getPhoto(getContext(), uri);
        if (!photo.isFile()) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(photo, ParcelFileDescriptor.parseMode(mode));
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection,
                                  String[] selectionArgs, String sortOrder) {
        File photo = getPhoto(getContext(), uri);
        String[] columns = projection == null
                ? new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : projection;
        MatrixCursor cursor = new MatrixCursor(columns);
        if (photo.isFile()) {
            MatrixCursor.RowBuilder row = cursor.newRow();
            for (String column : columns) {
                if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add(photo.getName());
                else if (OpenableColumns.SIZE.equals(column)) row.add(photo.length());
                else row.add(null);
            }
        }
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override public int delete(Uri uri, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }
}
