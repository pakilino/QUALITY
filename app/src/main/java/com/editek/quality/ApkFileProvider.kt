package com.editek.quality

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

class ApkFileProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    override fun getType(uri: Uri): String = "application/vnd.android.package-archive"

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw FileNotFoundException("Read-only access")
        return ParcelFileDescriptor.open(resolveApk(uri), ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor {
        val file = resolveApk(uri)
        val columns = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        return MatrixCursor(columns).apply {
            val row = newRow()
            columns.forEach { column ->
                when (column) {
                    OpenableColumns.DISPLAY_NAME -> row.add(file.name)
                    OpenableColumns.SIZE -> row.add(file.length())
                    else -> row.add(null)
                }
            }
        }
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? =
        throw UnsupportedOperationException("Read-only provider")

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int =
        throw UnsupportedOperationException("Read-only provider")

    override fun update(
        uri: Uri,
        values: ContentValues?,
        selection: String?,
        selectionArgs: Array<out String>?
    ): Int = throw UnsupportedOperationException("Read-only provider")

    private fun resolveApk(uri: Uri): File {
        val ctx = context ?: throw FileNotFoundException("Provider unavailable")
        if (uri.authority != "${ctx.packageName}.fileprovider" ||
            uri.pathSegments.size != 2 || uri.pathSegments[0] != "downloads") {
            throw FileNotFoundException("Invalid update URI")
        }
        val name = uri.lastPathSegment ?: throw FileNotFoundException("Missing APK name")
        if (!name.matches(Regex("quality-school-[0-9.]+\\.apk"))) {
            throw FileNotFoundException("Invalid APK name")
        }
        val root = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?: throw FileNotFoundException("Download folder unavailable")
        val file = File(root, name).canonicalFile
        if (file.parentFile != root.canonicalFile || !file.isFile) {
            throw FileNotFoundException("Update APK not found")
        }
        return file
    }

    companion object {
        fun uriForFile(context: Context, file: File): Uri =
            Uri.Builder()
                .scheme("content")
                .authority("${context.packageName}.fileprovider")
                .appendPath("downloads")
                .appendPath(file.name)
                .build()
    }
}
