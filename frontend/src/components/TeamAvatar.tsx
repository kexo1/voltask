function contrastingText(color: string) {
  const channels = [1, 3, 5].map((start) => {
    const value = Number.parseInt(color.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  return luminance > 0.179 ? '#000' : '#fff'
}

export default function TeamAvatar({
  name,
  color,
}: {
  name: string
  color?: string | null
}) {
  const words = name.trim().split(/\s+/)
  const initials = words.length > 1
    ? words[0][0] + words[words.length - 1][0]
    : words[0].slice(0, 2)

  return (
    <span
      className="app-page__team-avatar"
      aria-hidden="true"
      title={name}
      style={color ? { backgroundColor: color, color: contrastingText(color) } : undefined}
    >
      {initials.toUpperCase()}
    </span>
  )
}
