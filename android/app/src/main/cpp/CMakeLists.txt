cmake_minimum_required(VERSION 3.22.1)
project(aurora_node)

set(CMAKE_CXX_STANDARD 17)

add_library(aurora_node SHARED native-lib.cpp)
target_include_directories(aurora_node PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/include ${CMAKE_CURRENT_SOURCE_DIR}/include/node)

add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES
    IMPORTED_LOCATION ${CMAKE_CURRENT_SOURCE_DIR}/../jniLibs/${ANDROID_ABI}/libnode.so)

find_library(log-lib log)
target_link_libraries(aurora_node node ${log-lib} android c++_shared)
