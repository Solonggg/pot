/** 类型声明：pipeline/lib/fx-assets.mjs（供 src/main datasync gamedetails 域 import）。author: wangjie */

export declare const CAT_ICON: string
export declare const CAT_HOVER: string

/** icon / hover 两类 URL 集合 → "<分类>/<文件名>" 映射（同名不同 URL 撞名加 sha1 前缀）。 */
export declare function mapAssetUrls(iconUrls: Iterable<string>, hoverUrls: Iterable<string>): Map<string, string>
