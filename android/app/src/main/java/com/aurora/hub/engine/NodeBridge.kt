package com.aurora.hub.engine

import android.util.Log

/**
 * Thin JNI bridge to the Node.js runtime bundled in jniLibs (nodejs-mobile 18).
 * Node runs on a dedicated daemon thread; the Aurora Hub HTTP server listens on
 * 127.0.0.1 so the native UI can use the exact same REST API as the Docker Hub.
 */
object NodeBridge {
    private const val TAG = "AuroraNode"

    init {
        System.loadLibrary("node")
        System.loadLibrary("aurora_node")
    }

    external fun startNode(args: Array<String>, nodePath: String, redirect: Boolean): Int

    fun start(args: Array<String>, nodePath: String, onExit: (Int) -> Unit) {
        Thread({
            try {
                val code = startNode(args, nodePath, true)
                Log.i(TAG, "Node exited with $code")
                onExit(code)
            } catch (throwable: Throwable) {
                Log.e(TAG, "Node failed to start", throwable)
                onExit(-1)
            }
        }, "aurora-node").apply {
            isDaemon = true
            start()
        }
    }
}
