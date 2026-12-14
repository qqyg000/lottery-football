# 数据源说明

当前项目内置的数据文件用于程序可直接运行和演示算法流程。

## 历史比赛数据

`src/main/resources/data/historical_matches.csv` 保存 158 种来源赛事及其全部参赛球队的比赛，当前包含去重后的 239,359 场，日期范围为 2014-10-22 至 2026-09-27；导入流程以 2014-10-22 作为历史数据最早截点。18 类前端可查询赛事保留独立内部代码，其余比赛按国家队正式赛、国家队友谊赛、俱乐部正式赛和俱乐部友谊赛归类，欧国联保留单独内部类型并归入世界杯查询分组，原始赛事名保存在 `source_competition`。字段为：

```text
match_id,match_date,competition,home_team_cn,away_team_cn,home_score,away_score,neutral,match_type,source_competition
```

历史比分统一使用 90 分钟加伤停补时口径。数据源包括：

- [OpenFootball worldcup.json](https://github.com/openfootball/worldcup.json)：1930 年起世界杯决赛圈，直接使用 `score.ft`
- [Mart Jürisoo international_results](https://github.com/martj42/international_results)：成年男子国家队正式比赛和国际友谊赛，结合进球分钟剔除加时赛进球
- [FootballCSV europe-champions-league](https://github.com/footballcsv/europe-champions-league)：1955-56 至 2015-16 赛季欧冠，使用 `FT` 常规时间比分
- [OpenFootball club-world-cup](https://github.com/openfootball/club-world-cup)：2000 年起世俱杯，点球和加时场次读取括号中的 90 分钟比分
- FotMob 各赛事赛季接口、阿塞拜疆超级联赛、韩国职业联赛、韩国杯、苏足总杯、芬兰超级联赛，以及上述来源未覆盖且不重复的竞彩场次
- ESPN Scoreboard：国内杯赛、超级杯、洲际俱乐部赛事和俱乐部友谊赛
- Futbol24 按日及赛季比赛接口：按年度回补 2014 年以来 ESPN、FotMob 未收录的欧冠、俱乐部友谊赛，并补充罗甲、罗超杯、阿塞杯、芬超、芬兰杯、丹超、丹麦杯、波超杯、波甲、奥甲、苏超、苏足总杯、土超、土耳其杯、匈甲、匈牙利杯、克甲、塞浦甲和哈萨超
- [Foot Mercato 俱乐部友谊赛日历](https://www.footmercato.net/international/amicaux-club/calendrier/)：补齐 Futbol24 和 FotMob 在 2026 当前赛季遗漏的已完场友谊赛
- FotMob 按赛季接口：权威重建德甲、德乙、德国杯、德国超级杯，并补充俱乐部赛、苏足总杯、芬甲、荷兰杯、西甲、西乙、苏格兰联赛杯、芬兰联赛杯、瑞典杯、瑞甲、亚冠精英、Play-offs 1/2、韩挑战联、韩国杯、韩职、瑞超、荷甲、荷乙、葡超、欧协联、比甲、比利时杯、比超杯、希超、捷甲、挪超、瑞士杯、瑞士超、保杯、保超、爱超、塞超、塞杯、斯洛伐超、斯洛伐杯、卢森联、卢森杯、法罗超、法罗杯、黑山甲、冰超、冰岛杯和威尔士超
- Soccerway 韩国杯赛季结果页：补齐 FotMob 旧赛季接口仅返回后期轮次的问题
- Futbol24 按赛季接口：补齐 FotMob 历史覆盖不足的塞杯、卢森杯、法罗杯和威联杯
- 阿塞拜疆职业足球联盟（PFL）官方接口：补齐 Futbol24 未收录的阿塞杯第一资格轮和阿塞超升降级附加赛
- Sofascore Club Friendly Games：Futbol24 不可用时的俱乐部友谊赛降级来源
- VietnamPlus（越通社）援引 VFF 的已核验赛报：补齐公开赛程接口通常漏掉的国家队对俱乐部训练赛，包括越南赴韩集训 [6-0 始兴市民](https://www.vietnamplus.vn/doi-tuyen-viet-nam-gianh-chien-thang-dam-6-0-tai-han-quoc-post1122468.vnp)、[2-1 龙仁FC](https://www.vietnamplus.vn/doi-tuyen-viet-nam-gianh-chien-thang-thu-2-tai-han-quoc-post1123089.vnp) 和 [2-1 江原FC](https://www.vietnamplus.vn/doi-tuyen-viet-nam-toan-thang-trong-chuyen-tap-huan-tai-han-quoc-post1123941.amp) 的 3 场比赛

上述四个公共仓库均采用 CC0 公共领域许可。中文球队名优先复用 `historical_odds_data.csv`；赔率表未出现过的国家队采用已核验兜底名称，无法可靠映射的俱乐部比赛不导入。

公共历史源通过 `scripts/import-public-history.mjs` 导入。脚本默认只检查增量，传入 `--write` 才会写文件；下载缓存位于 `target/public-history-cache`。公共源比赛使用 `OPEN-{source}-{hash}` ID，比分重建脚本会保留这些记录。

参赛球队的扩展历史通过 `scripts/import-supplemental-history.mjs` 导入，下载缓存位于 `target/supplemental-history-cache`。脚本强制裁剪 2014-10-22 之前的记录，并按比赛 ID、同赛事同日对阵、同赛事相邻日期同比分及“同一赛事中同队同日同得失球”四层去重；最后一种重复会合并记录，并把确认出的对手别名写入 `team_name_mappings.csv`，俱乐部友谊赛不使用该推断规则。对于本次人工确认的队名，脚本还会在同赛事前后一天内按相同得失球和不同数据源兜底去重，但不会据此自动推断对手映射。Futbol24 俱乐部友谊赛从 2014 年起读取完整年度赛果，旧数据不再受最近 30 天按日接口的限制；Foot Mercato 分页日历用于补齐当前赛季的来源内缺口。ESPN、FotMob、Soccerway、Futbol24、Foot Mercato、Sofascore、PFL、VietnamPlus、UEFA、圣吉联合官网和佐加顿斯官网核验比赛分别使用 `ESPN-{id}`、`FOTMOB-{id}`、`SOCCERWAY-{id}`、`FUTBOL24-{id}`、`FOOTMERCATO-{id}`、`SOFASCORE-{id}`、`PFL-{id}`、`VIETNAMPLUS-{postId}`、`UEFA-{id}`、`RUSG-{id}`、`DIF-{date}-{opponent}`，国家队公共源比赛使用确定性 `OPEN-{source}-{hash}`。可用 `--only-sources` 逗号分隔指定本次导入源。使用 `--update-existing-regulation-scores-only` 时，脚本只会更新已有比赛 ID 的 90 分钟比分，不新增比赛、不删除记录，也不执行全量去重；缺少可核验详情的加时或点球比赛会保持原值。国家队对俱乐部训练赛按 `CLUB_FRIENDLY` 归类；无传统主客场且在集训地进行的比赛标记为中立场。

历史比赛使用以下内部类型和回测权重：

- `OFFICIAL`：正式比赛，权重 1.0
- `INTERNATIONAL_FRIENDLY`：国家队国际窗口友谊赛，权重 0.5
- `CLUB_FRIENDLY`：俱乐部正常阵容友谊赛，权重 0.3

类型权重会与 Dixon-Coles 时间衰减权重相乘。`source_competition` 保存原始赛事名，用于历史交手弹窗；内部 `competition` 分类不会加入前端赛事下拉框。

程序启动和点击“更新数据”时会动态加载近期赛程，因此赛程、开球时间、场地、状态等易变字段不再存入历史比赛 CSV。

## 欧国联

欧国联使用内部代码 `UEFA_NATIONS_LEAGUE`，保留真实赛事来源和主客场属性；查询、参数档案和回测统计统一归入 `WORLD_CUP`，选择世界杯时一并显示欧国联卡片，前端不增加独立赛事入口或合并说明。比赛卡片、推荐汇总和历史比赛记录仍显示真实赛事名称“欧国联”，接口 `competition` 表示查询及统计分组，`competitionName` 表示真实赛事名称，`groupName` 保留原始赛事与轮次信息。回测按欧国联自身的两年届次选择“本届 / 含上届”，再合并到世界杯统计，避免世界杯决赛结束日把九月欧国联排除。该内部类型不应用世界杯主办国与种子队加成，赛前模型只使用比赛日之前的数据。

导入起点为 `2014-10-22`，由于[首届赛事于 2018-09-06 开始](https://www.uefa.com/uefanationsleague/news/0253-0d82228e134c-5dc931ea1e1f-1000--inaugural-uefa-nations-league-under-way/)，实际最早记录为该日。赛程源为 FotMob `9806/9807/9808/9809`（A/B/C/D 级）以及 `10717/10718/10719`（升降级附加赛），ESPN `uefa.nations` 补充近期赛程。FotMob 不存在的赛季不导入，所有日期转为北京时间；加时和点球场次读取比赛详情中的 90 分钟比分，详情不可核验时停止历史导入。

历史赛果与体彩赔率分别执行：

```powershell
node scripts/import-uefa-nations-league.mjs --write
node scripts/import-sporttery-total-goals-odds.mjs --start=2018-09-06 --end=2026-09-27 --competition=UEFA_NATIONS_LEAGUE --report=reports/uefa-nations-league-odds-import.json
```

赛果脚本默认预览，`--write` 落盘，`--refresh` 重新下载缓存，`--end=yyyy-MM-dd` 限制截止日。赔率脚本的结束日期应按需要调整；欧国联体彩 `leagueId=127`，只对确有官方投注市场的比赛保存赔率，不为未开售或停售场次填充估算赔率。2026-09-27 导入详情见 `reports/uefa-nations-league-import.json` 和 `reports/uefa-nations-league-odds-import.json`。

后续点击现有“更新数据”会同步欧国联赛程、赛果和近期竞彩赔率；选择历史日期再点击时，同时强制刷新该日所属分组的历史初盘赔率。远程数据继续使用现有赛程和体彩缓存，断网时内置历史比赛仍可加载。

## 欧洲冠军联赛

欧冠赛程和历史结果优先由 ESPN Scoreboard 接口动态加载，并使用 Futbol24 `league_id=8` 补齐 ESPN 不可用或漏场的资格赛。ESPN 分为两个赛事代码：

- `uefa.champions_qual`：资格赛与附加赛
- `uefa.champions`：联赛阶段与淘汰赛

应用只动态加载当前日期前 30 天至后 7 天，历史样本直接使用本地 `historical_matches.csv` 中 `competition=CHAMPIONS_LEAGUE` 的记录，其中可映射球队的样本已扩展到 1955-56 赛季。Futbol24 比赛日期取赛事 URL 中的当地日历日，开球时刻再换算为 `Asia/Shanghai`，避免欧洲晚场被错误归到次日。相关地址和超时时间配置位于 `src/main/resources/application.yml` 的 `champions-league.espn-update` 与 `club-competitions.schedule-update` 节点，日期窗口和计算时区配置位于 `data-refresh` 节点。

## 其他赛事

以下赛事由 ESPN Scoreboard 动态加载当前日期前 30 天至后 7 天：

- `uefa.euro`：欧洲杯
- `conmebol.america`：美洲杯
- `fifa.cwc`：世俱杯
- `uefa.europa`、`uefa.europa_qual`：欧罗巴正赛、资格赛与附加赛
- `eng.1`：英超
- `esp.1`：西甲
- `ita.1`：意甲
- `ger.1`：德甲
- `fra.1`：法甲
- `por.1`：葡超
- `ned.1`：荷甲
- `arg.1`：阿甲
- `uefa.nations`：欧国联，归入世界杯查询分组

为补足上述 17 类赛事参赛球队的近期样本，同一刷新流程还会加载：

- `fifa.friendly`：国家队国际友谊赛
- 世界杯各大洲预选赛、欧预赛、金杯赛、非洲杯和亚洲杯：国家队其他正式比赛
- 国内杯赛、超级杯、欧协联、解放者杯、南美杯等：俱乐部其他正式比赛
- `club.friendly`、国际冠军杯、酋长杯、英超亚洲杯和甘伯杯：俱乐部正常阵容友谊赛
- FotMob `leagueId=489`：俱乐部赛，其中该接口只提供当前赛季，长期历史由 ESPN 补齐
- FotMob `leagueId=54/146/209/8924`：德甲、德乙、德国杯和德国超级杯的 2014-10-22 至今完整历史与点击更新来源
- FotMob `leagueId=137`：苏足总杯完整赛季历史和近期比赛，开球时间统一转换为 `Asia/Shanghai`
- FotMob `leagueId=180/342/171/168`：苏格兰联赛杯、芬兰联赛杯、瑞典杯和瑞甲完整赛季历史
- FotMob `leagueId=172/9422`：瑞典与韩国 Play-offs 1/2 完整赛季历史，统一保留来源赛事名 `Play-offs 1/2`
- FotMob `leagueId=525`：亚冠精英及其改制前赛事历史；2014 至 2022 使用自然年赛季，2023-24 起使用跨年赛季
- FotMob `leagueId=9116/9551`：韩挑战联和韩国杯赛程
- Soccerway 韩国杯赛季结果页：补齐 FotMob 旧赛季接口遗漏的早期轮次，历史赛季按比赛 ID 去重合并
- FotMob `leagueId=262`：阿塞超正式比赛
- FotMob `leagueId=51`：芬超完整赛季历史
- FotMob `leagueId=251/235/140`：芬甲、荷兰杯和西乙完整赛季历史，并接入点击“更新数据”的近期赛程刷新链路
- FotMob `leagueId=87`：西甲完整赛季历史和近期赛程，其中 2022-2023 赛季已核对为 380 场
- FotMob `leagueId=9080`：韩职完整赛季历史
- FotMob `leagueId=67/57/111/61`：瑞超、荷甲、荷乙和葡超完整赛季历史
- FotMob `leagueId=185/187/58`：葡甲、葡联赛杯和荷乙升降级附加赛完整赛季历史，并接入点击“更新数据”的近期赛程刷新链路
- FotMob `leagueId=188`：葡超杯完整赛季历史和近期比赛
- FotMob `leagueId=74`：欧超杯 2015 年起的完整历史和点击“更新数据”的历史补齐来源，ESPN `uefa.super_cup` 与体彩欧超杯赛果共同补充；统一归入 `CLUB_OFFICIAL_OTHER`，来源赛事名为“欧超杯”，按中立场与 90 分钟比分处理
- FotMob `leagueId=138/110`：西国王杯和法乙从 2014-10-22 起的完整赛季历史，并接入点击“更新数据”的历史补齐；ESPN `esp.copa_del_rey/fra.2` 和体彩同名赛事补充近期数据，统一归入 `CLUB_OFFICIAL_OTHER`
- `VERIFIED-ANGERS-TROYES`：补齐 2021-07-24 昂热 3:0 特鲁瓦的中立场友谊赛，[现场赛报](https://www.lequipe.fr/Football/Actualites/En-match-de-preparation-angers-domine-aisement-troyes-en-une-periode/1272741)已核验比分；UTC 15:00 转为北京时间 23:00，运行时同步保留已核验记录
- FotMob `leagueId=10216/10615`：欧协联正赛和资格赛完整赛季历史
- FotMob `leagueId=40/149/266/164/69`：比甲、比利时杯、比超杯、瑞士杯和瑞士超完整赛季历史
- FotMob `leagueId=135/122/59`：希超、捷甲和挪超完整赛季历史
- FotMob `leagueId=271/270/126/182/183/176/177`：保杯、保超、爱超、塞超、塞杯、斯洛伐超和斯洛伐杯完整赛季历史
- FotMob `leagueId=229/9527/250/9523/232/215/217/116`：卢森联、卢森杯、法罗超、法罗杯、黑山甲、冰超、冰岛杯和威尔士超完整赛季历史
- Futbol24 `league_id=472`：ESPN 未覆盖的俱乐部友谊赛
- Futbol24 `league_id=8`：欧冠完整赛季历史及近期比赛，作为 ESPN 的缺场补充源
- Futbol24 `league_id=9`：欧罗巴完整赛季历史及近期比赛，负责补齐 ESPN 未切换到新赛季时缺失的资格赛完场比分
- Futbol24 `league_id=48/286`：罗甲和罗超杯完整赛季历史及近期比赛
- Futbol24 `league_id=338`：葡超杯近期比赛，作为 FotMob 的交叉校验和更新补充源
- Foot Mercato `FOOTMERCATO-CLUB-FRIENDLY`：分页补齐 2026 当前赛季 Futbol24、FotMob 未收录的俱乐部友谊赛
- Futbol24 `league_id=525`：阿塞杯历史和近期比赛
- Futbol24 `league_id=322`：芬超完整赛季历史和近期比赛
- Futbol24 `league_id=324`：芬兰杯完整赛季历史和近期比赛
- Futbol24 `league_id=28`：丹超完整赛季历史和近期比赛
- Futbol24 `league_id=297`：波超杯完整赛季历史和近期比赛
- Futbol24 `league_id=107`：波甲完整赛季历史和近期比赛
- Futbol24 `league_id=15`：奥甲完整赛季历史和近期比赛
- Futbol24 `league_id=51`：苏超完整赛季历史和近期比赛
- Futbol24 `league_id=520`：苏足总杯完整赛季历史和近期比赛，作为 FotMob 的交叉校验和更新补充源
- Futbol24 `league_id=133`：土超完整赛季历史和近期比赛
- Futbol24 `league_id=537`：土耳其杯完整赛季历史和近期比赛
- Futbol24 `league_id=33`：丹麦杯完整赛季历史和近期比赛
- Futbol24 `league_id=92`：匈甲完整赛季历史和近期比赛
- Futbol24 `league_id=531`：匈牙利杯完整赛季历史和近期比赛
- Futbol24 `league_id=26`：克甲完整赛季历史和近期比赛
- Futbol24 `league_id=75`：塞浦甲完整赛季历史和近期比赛
- Futbol24 `league_id=269`：哈萨超完整赛季历史和近期比赛
- Futbol24 `league_id=70/534/868/291`：威联杯、塞杯、卢森杯和法罗杯完整赛季历史及近期比赛
- Futbol24 `league_id=60/310`：斯洛文甲和亚美尼超完整赛季历史及近期比赛，统一按 `Asia/Shanghai` 转换开球日期
- PFL 官方 `games/show/{id}`：阿塞杯第一资格轮和阿塞超升降级附加赛的核验赛果
- Sofascore `tournamentId=853`：Futbol24 不可用时的俱乐部友谊赛降级来源
- VietnamPlus/VFF 已核验赛报：国家队对俱乐部训练赛，使用 `VERIFIED-VIETNAMPLUS` 来源键定向导入

欧超杯定向导入命令：`node scripts/import-supplemental-history.mjs --only-sources FOTMOB-74 --compact --write`。FotMob 的赛季标签可能对应次年八月的决赛，因此更新会从历史起点读取各赛季并按实际开球时间过滤，按对阵去重。2026 年巴黎圣曼 2:1 维拉的开球时间为 `2026-08-12T19:00:00Z`，转换后为北京时间 `2026-08-13 03:00`；英文队名通过统一映射转换为“巴黎圣曼”和“维拉”。比赛结果已与[巴黎官网](https://www.psg.fr/en/matches/mens-football/20262027/paris-vs-aston-villa-2026-08-12)核对。

西国王杯、法乙及昂热友谊赛可定向导入：`node scripts/import-supplemental-history.mjs --only-sources FOTMOB-138,FOTMOB-110,VERIFIED-ANGERS-TROYES --compact --write`。来源“国王杯”“西班牙国王杯”和“Copa del Rey”统一显示为“西国王杯”；“昂熱”归一为“昂热”，“Grenoble”“Grenoble Foot 38”和“格勒诺布尔”归一为“格勒诺布”。开球时间先转换为 `Asia/Shanghai` 再取日期，已核实 2024-01-17 毕尔巴鄂 2:0 阿拉维斯、2024-04-21 昂热 2:1 特鲁瓦和 2026-05-10 格勒诺布 1:0 特鲁瓦分别为北京时间 04:00、01:00 和 02:00。

上述 FotMob、Futbol24 可信固定联赛、杯赛和 FotMob 俱乐部赛按整项赛事进入运行时缓存，即使新升班马暂时没有映射也不会被丢弃；ESPN 和 Foot Mercato 开放式俱乐部友谊赛仍要求至少一方能映射到系统球队。已映射球队使用统一名称，未被体彩收录的低级别、预备队或临时对手保留数据源官方名称并写入自映射。瑞超、芬超、韩职和苏足总杯使用独立赛事代码，韩国杯归入韩职展示；其余国家队和俱乐部补充源仍使用内部分类代码，不会加入前端 18 类赛事加“全部”的下拉选项。

巴甲、巴乙、巴西杯、巴西东北杯（Copa do Nordeste）和圣保罗州锦标赛（Campeonato Paulista）在历史导入、运行时赛程和体彩结果入口统一排除，不会写入静态数据或运行时缓存。

所有成功结果都会缓存到 `config/club-competition-schedules.json`；点击“更新数据”时，常规赛程和俱乐部杯赛等补充赛事统一回溯过去 30 天并读取未来 7 天，窗口外历史缓存继续保留。外部 UTC 开球时间统一转换为 `Asia/Shanghai`；北京时间 `00:00` 准点开赛的卡片归入前一天并排在当天其他比赛之后。2014-10-22 起的长期历史由 `historical_matches.csv` 提供。服务启动时读取已有补充缓存，只有点击“更新数据”或调用刷新接口时才主动请求补充远程源。相关配置位于 `application.yml` 的 `club-competitions.schedule-update` 和 `data-refresh` 节点。

## 全场比分口径

系统只保存 90 分钟加伤停补时的全场比分，不抓取半场比分。ESPN 赛事会根据进球明细排除加时赛和点球大战；FotMob 对 `AET` 和点球决胜场次读取比赛详情中的 90 分钟 `FT` 检查点，详情缺失时不使用加时后的最终比分；Futbol24 的赛季接口出现 `AET`、`AP` 或点球比分时，会继续读取比赛详情页的 `FT` 比分，详情缺失时不使用加时后的最终比分；Sofascore 优先读取 `normaltime`；OpenFootball 标记为加时赛的最终比分不会直接写入常规时间赛果。俱乐部官网等 `VERIFIED-*` 核验源优先于聚合比分源，可覆盖同日同对阵的错误赛果。

本次导入核验至 2026-09-19：西国王杯 1,314 场、法乙 4,271 场，保留原有法乙升降级附加赛；补齐 46 个历史别名映射后清理 1,183 条重复记录。重复执行上述定向导入，新增、修改和去重数量均为 0。

## 体彩玩法开售状态、让球数与总进球数

全场胜平负和全场让球胜平负自动选择及最新赔率来自中国体彩网的[足球赛果开奖页面](https://www.lottery.gov.cn/jc/zqsgkj/)和[竞彩足球计算器](https://www.sporttery.cn/jc/jsq/zqbf/)。程序调用页面实际使用的三个官方接口：

`https://webapi.sporttery.cn/gateway/uniform/football/getUniformMatchResultV1.qry`

`https://webapi.sporttery.cn/gateway/uniform/football/getMatchCalculatorV1.qry`

`https://webapi.sporttery.cn/gateway/uniform/football/getOddsHistoryV1.qry`

字段口径：

- 赛果接口的 `h`、`d`、`a` 以及在售接口的 `had` 用于判断全场胜平负
- 赛果接口的 `goalLine` 以及在售接口的 `hhad.goalLine` 表示全场让球胜平负的让球数
- 在售接口的 `had`、`hhad` 直接提供当前赔率；已完赛场次从赔率历史接口的 `hadList`、`hhadList` 选择更新时间最新的一条
- 在售接口的 `ttg` 和赔率历史接口的 `ttgList` 提供总进球数赔率，`s0` 至 `s6` 对应 0 至 6 球，`s7` 对应 7 球及以上
- `matchId`、`matchDate`、`leagueId`、`allHomeTeam`、`allAwayTeam` 用于关联本地赛程
- `sectionsNo999` 用于已完赛场次的比分复核

体彩日期和外部赛程数据转换后的日期可能相差一天，因此常规查询允许一天日期偏差，并同时校验赛事、主客队和比分，避免仅按队名误关联。结果写入 `config/sporttery-market-selections.json`；默认采用体彩结果，用户可逐场手工覆盖。点击“更新数据”时，会以北京时间当天为基准强制读取最近 30 天体彩赛果，再按“赛事、日期、映射后的主客队”与 ESPN、FotMob 等赛程合并；双方球队无法全部匹配时，仅允许同日、同比分且至少一方球队匹配的记录合并。体彩未销售的俱乐部友谊赛继续由 Futbol24 等补充源提供。赔率仍按缺失状态和近期窗口增量刷新，避免对最近 30 天每场比赛重复请求赔率历史。相关配置位于 `application.yml` 的 `sporttery.result-update` 节点，其中 `result-lookback-days` 默认为 30。

## 历史初盘赔率

`src/main/resources/data/historical_odds_data.csv` 保存属于系统已支持赛事的胜平负、让球胜平负和总进球数初盘赔率。字段为：

```text
match_id,match_date,competition,home_team_cn,away_team_cn,home_team_en,away_team_en,home_score,away_score,neutral,sporttery_match_number,handicap,normal_win,normal_draw,normal_lose,handicap_win,handicap_draw,handicap_lose,total_goals_0,total_goals_1,total_goals_2,total_goals_3,total_goals_4,total_goals_5,total_goals_6,total_goals_7_plus,total_goals_updated_at,total_goals_source_match_id
```

基础导入脚本只保留 18 类赛事、有完场比分且至少包含一组完整初盘赔率的记录。官方体彩增量脚本还会追加当前在售但本地尚无赛程行的比赛；未完赛行保留空比分并按 `SCHEDULED` 加载，不会误标为已完赛。接口英文球队名与赔率表英文名关联后，统一转换为赔率表中的最新中文名。脚本会继续执行 `reconcile-historical-scores.mjs`，用 FotMob 或已核验接口赛果纠正原始文件中合计 7 球的压缩比分、跨日日期和主客顺序，再重建去重后的历史比赛文件。

运行以下命令可以从新的原始赔率文件重新生成：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/import-historical-odds.ps1 -SourcePath "C:\path\to\his-data.csv"
```

指定日期范围的官方赔率可以先通过接口写入缓存，再用脚本合并到内置文件。历史补取接口只保留系统支持的 18 类赛事，并从 `hadList`、`hhadList` 中选择更新时间最早的有效记录作为初盘：

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:8080/api/football/data/refresh-historical-odds?startDate=2026-04-21&endDate=2026-06-10"
powershell -ExecutionPolicy Bypass -File scripts/merge-sporttery-cache-odds.ps1 -StartDate "2026-04-21" -EndDate "2026-06-10"
```

补取接口单次最多查询 366 天。程序启动时会把历史赔率合并到已有赛程，同一日期、赛事和主客队的记录只保留一场。按日查询可以展示动态赔率。回测按北京时间及各赛事的本届或上届起始日筛选，优先使用已入库的历史初盘，未入库的场次再关联本地赔率缓存。

总进球数历史赔率可直接从中国体彩网官方赛果、计算器和赔率历史接口合并到现有 CSV。脚本按比赛选择 `hadList`、`hhadList` 和 `ttgList` 中更新时间最早的一组完整赔率；本地缺少比赛行时会追加完整的赛事、球队、赛果、编号和三类初盘赔率。球队关联优先使用全局已验证别名，再使用赛事级历史别名，避免“皇马/皇家马德里”等简称生成重复比赛。执行报告会记录新增行、赔率补全数量、官方接口不可用场次和失败明细：

```powershell
node scripts/import-sporttery-total-goals-odds.mjs --start=2024-06-14 --end=2026-08-15 --report=reports/sporttery-total-goals-import-2024-06-14-to-2026-08-15.json
```

点击“更新数据”时，运行时体彩更新链路会同时读取 `ttg` 和 `ttgList`，并把总进球数最新赔率写入 `config/sporttery-market-selections.json`。历史回测仍使用 CSV 中记录的最早完整赔率，避免使用临场或赛后信息。

### 2026-12-14 回测数据补充

通过上述官方赛果与赔率历史接口核对 2026-08-06 至 2026-12-14 的竞彩记录。导入工具沿用应用中的赛事分组，意大利杯和意杯归入意甲。本次仅新增 1,099 条有常规时间比分和完整初盘的记录，补齐原来缺少比分的 26 条记录，已有非空比分及赔率保持不变。另有 3 条新增记录缺少完整赛果，未纳入本次回测。合并后 `historical_odds_data.csv` 共 30,829 行数据。

阿甲在本地的赔率记录截至 2019-02-03。按项目使用的体彩赛事编号 77 查询 2025-01-24 至 2026-12-14 的赛果返回 0 条，因此两种范围都没有可用样本。未跨届借用旧赔率或估算缺失赔率。

## 球队中文名

球队中文名映射入口位于 `src/main/java/com/eason/worldcup/util/ClubTeamNameTranslator.java`。程序启动时读取 `team_name_mappings.csv`，按来源优先级建立英文名、历史简称和体彩中文名之间的映射；自动生成的数据优先使用体彩接口标准名，人工确认的 `MANUAL` 映射可以覆盖该标准名。

点击“更新数据”后，FotMob、ESPN 和 OpenFootball 返回的英文球队名都会经过该映射。赔率表从未出现过的球队只使用代码中已核验的兜底名称，未知球队保留数据源原名，避免自动音译造成误匹配。
