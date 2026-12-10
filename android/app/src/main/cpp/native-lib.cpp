#include <jni.h>
#include <android/log.h>
#include <pthread.h>
#include <unistd.h>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "node.h"

#define LOG_TAG "AuroraNode"

static int g_stdout_pipe[2];
static int g_stderr_pipe[2];

static void redirect_pipe(int fd, int priority) {
    char buffer[2048];
    ssize_t count;
    while ((count = read(fd, buffer, sizeof(buffer) - 1)) > 0) {
        if (buffer[count - 1] == '\n') --count;
        buffer[count] = '\0';
        __android_log_write(priority, LOG_TAG, buffer);
    }
}

static void* stdout_thread(void*) {
    redirect_pipe(g_stdout_pipe[0], ANDROID_LOG_INFO);
    return nullptr;
}

static void* stderr_thread(void*) {
    redirect_pipe(g_stderr_pipe[0], ANDROID_LOG_ERROR);
    return nullptr;
}

static bool start_redirect() {
    if (pipe(g_stdout_pipe) != 0) return false;
    if (pipe(g_stderr_pipe) != 0) return false;
    dup2(g_stdout_pipe[1], STDOUT_FILENO);
    dup2(g_stderr_pipe[1], STDERR_FILENO);
    pthread_t t1;
    pthread_t t2;
    pthread_create(&t1, nullptr, stdout_thread, nullptr);
    pthread_create(&t2, nullptr, stderr_thread, nullptr);
    pthread_detach(t1);
    pthread_detach(t2);
    return true;
}

extern "C" JNIEXPORT jint JNICALL
Java_com_aurora_hub_engine_NodeBridge_startNode(
        JNIEnv* env,
        jobject /* this */,
        jobjectArray javaArgs,
        jstring nodePath,
        jboolean redirect) {
    const char* path = env->GetStringUTFChars(nodePath, nullptr);
    setenv("NODE_PATH", path, 1);
    env->ReleaseStringUTFChars(nodePath, path);

    const jsize count = env->GetArrayLength(javaArgs);
    std::vector<std::string> storage;
    storage.reserve(static_cast<size_t>(count));
    for (jsize i = 0; i < count; ++i) {
        auto arg = static_cast<jstring>(env->GetObjectArrayElement(javaArgs, i));
        const char* chars = env->GetStringUTFChars(arg, nullptr);
        storage.emplace_back(chars);
        env->ReleaseStringUTFChars(arg, chars);
        env->DeleteLocalRef(arg);
    }

    std::vector<char*> argv;
    argv.reserve(storage.size() + 1);
    for (auto& item : storage) {
        argv.push_back(const_cast<char*>(item.c_str()));
    }
    argv.push_back(nullptr);

    if (redirect) {
        start_redirect();
    }

    int code = node::Start(static_cast<int>(storage.size()), argv.data());
    __android_log_print(ANDROID_LOG_INFO, LOG_TAG, "node exited with code %d", code);
    return code;
}
