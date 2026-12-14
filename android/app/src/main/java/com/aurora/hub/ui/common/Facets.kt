package com.aurora.hub.ui.common

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.aurora.hub.data.FilterOption
import com.aurora.hub.data.VodItem
import com.aurora.hub.ui.theme.AuroraColors

private val yearPattern = Regex("""(?<!\d)(18|19|20)\d{2}(?!\d)""")
private val regionSeparator = Regex("[/、，,；;|]+")
private val missingRegions = setOf("", "未知", "地区", "其他", "无", "-", "--", "<nil>", "null", "N/A")
private val regionAliases = mapOf(
    "国产" to "中国大陆", "中国" to "中国大陆", "内地" to "中国大陆", "大陆" to "中国大陆",
    "香港" to "中国香港", "港剧" to "中国香港", "台湾" to "中国台湾", "澳门" to "中国澳门",
    "美剧" to "美国", "United States" to "美国", "USA" to "美国",
    "United Kingdom" to "英国", "UK" to "英国", "Japan" to "日本", "Korea" to "韩国",
)

fun VodItem.releaseYear(): String = yearPattern.find(year.orEmpty())?.value.orEmpty()

fun VodItem.regions(): List<String> = area.orEmpty().split(regionSeparator)
    .map(String::trim)
    .filterNot(missingRegions::contains)
    .map { regionAliases[it] ?: it }
    .distinct()

fun VodItem.matchesSearchFacets(genre: String, year: String, area: String): Boolean =
    (genre.isBlank() || typeName == genre) && (year.isBlank() || releaseYear() == year) &&
        (area.isBlank() || area in regions())

@Composable
fun SearchFacetMenus(
    items: List<VodItem>,
    genre: String,
    year: String,
    area: String,
    onGenre: (String) -> Unit,
    onYear: (String) -> Unit,
    onArea: (String) -> Unit,
) {
    val genres = remember(items) { items.mapNotNull { it.typeName }.filter(String::isNotBlank).distinct().sorted() }
    val years = remember(items) { items.map { it.releaseYear() }.filter(String::isNotBlank).distinct().sortedDescending() }
    val regions = remember(items) { items.flatMap { it.regions() }.distinct().sorted() }
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        item { FacetMenu("类型", genre, genres.map { FilterOption(it, it) }, onGenre) }
        item { FacetMenu("年份", year, years.map { FilterOption(it, it) }, onYear) }
        item { FacetMenu("地区", area, regions.map { FilterOption(it, it) }, onArea) }
    }
}

@Composable
fun FacetMenu(label: String, value: String, options: List<FilterOption>, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    var focused by remember { mutableStateOf(false) }
    val choices = options.filter { it.value.isNotBlank() && it.value != "all" && it.name != "全部" }
        .distinctBy { it.value }
    val selected = choices.firstOrNull { it.value == value }?.name ?: value
    Box {
        OutlinedButton(
            onClick = { open = true },
            enabled = choices.isNotEmpty() || value.isNotEmpty(),
            modifier = Modifier.onFocusChanged { focused = it.hasFocus },
            border = BorderStroke(1.dp, if (focused || value.isNotEmpty()) AuroraColors.Gold else AuroraColors.LineStrong),
            colors = ButtonDefaults.outlinedButtonColors(
                containerColor = if (focused) AuroraColors.SurfaceHigh else AuroraColors.Surface,
                contentColor = if (focused || value.isNotEmpty()) AuroraColors.GoldLight else AuroraColors.Ink,
                disabledContentColor = AuroraColors.Muted,
            ),
        ) {
            Text(
                when {
                    selected.isNotEmpty() -> selected
                    choices.isEmpty() -> "$label 暂无"
                    else -> label
                },
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
            )
            Icon(Icons.Rounded.ExpandMore, contentDescription = label, modifier = Modifier.padding(start = 3.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.heightIn(max = 300.dp)) {
            (listOf(FilterOption("全部$label", "")) + choices).forEach { option ->
                var itemFocused by remember(option.value) { mutableStateOf(false) }
                DropdownMenuItem(
                    modifier = Modifier.onFocusChanged { itemFocused = it.hasFocus },
                    text = { Text(option.name, color = if (option.value == value || itemFocused) AuroraColors.GoldLight else AuroraColors.Ink) },
                    onClick = { open = false; onChange(option.value) },
                )
            }
        }
    }
}
