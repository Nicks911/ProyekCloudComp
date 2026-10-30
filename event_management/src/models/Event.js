export class Event {
  constructor({ title, category, date, location, seats }) {
    this.id = `${title}-${date}`;
    this.title = title;
    this.category = category;
    this.date = date;
    this.location = location;
    this.seats = seats;
  }

  get categoryInitial() {
    return this.category.slice(0, 1);
  }

  matches(searchTerm, category) {
    const query = searchTerm.trim().toLowerCase();
    const matchesText = !query || `${this.title} ${this.location}`.toLowerCase().includes(query);
    const matchesCategory = category === 'all' || this.category === category;
    return matchesText && matchesCategory;
  }
}
